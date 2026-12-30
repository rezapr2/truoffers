import type { Model } from 'mongoose';
import type { RobotsCacheDocument } from '../../../../src/schemas/robots-cache.schema';
import { PageLoader, PageLoaderDeps } from '../../../../src/scraper/pipeline/page-loader';
import { CrawlDeniedError, GateContext } from '../../../../src/scraper/safety/crawl-gate.service';
import { DomainRateLimiter, RateLimitDelayError } from '../../../../src/scraper/safety/rate-limiter.service';
import { RobotsService } from '../../../../src/scraper/safety/robots.service';
import { SafeFetchService } from '../../../../src/scraper/safety/safe-fetch.service';
import { fixtureNetworkPolicy } from '../../../../src/scraper/safety/ssrf-policy';

/**
 * A website that asks for 10 seconds between requests, read by a job that starts over whenever it is handed back.
 * Anything a stage can't resume from has to be waited for in the job, or the stage never gets past it.
 */
const SHOP = 'shop.test';
const ROBOTS = 'user-agent: *\ncrawl-delay: 10\nallow: /\n';
const PAGE = '<html><head><title>Shop</title></head><body>Menu</body></html>';

type Answer = { redirectTo: string } | { body: string; contentType?: string };

function website(answer: (url: URL) => Answer, options: { robotsApply?: boolean; resumesBetweenPages?: boolean } = {}) {
  const slots = new Map<string, number>();
  const redis = {
    scraperAcquireSlot: async (key: string, interval: number) => {
      const wait = (slots.get(key) ?? 0) - Date.now();
      if (wait > 0) return wait;
      slots.set(key, Date.now() + interval);
      return 0;
    },
  };
  const cached = new Map<string, Record<string, any>>();
  const cache = {
    findOne: ({ origin }: { origin: string }) => ({ lean: async () => cached.get(origin) ?? null }),
    updateOne: async ({ origin }: { origin: string }, update: { $set: Record<string, any> }) => void cached.set(origin, update.$set),
  };

  const requests: { url: string; at: number }[] = [];
  const fetcher = new SafeFetchService(fixtureNetworkPolicy(new Set([SHOP])), async () => [{ address: '127.0.0.1', family: 4 }]);
  jest.spyOn(fetcher as any, 'request').mockImplementation(async (...args: unknown[]) => {
    const url = args[0] as URL;
    requests.push({ url: url.href, at: Date.now() });
    const answered = url.pathname === '/robots.txt' && url.protocol === 'https:' ? { body: ROBOTS, contentType: 'text/plain' } : answer(url);
    if ('redirectTo' in answered) return answered;
    const { body, contentType = 'text/html' } = answered;
    return { result: { finalUrl: url.href, status: 200, headers: {}, contentType, body, bytes: body.length, compressedBytes: body.length, truncated: false } };
  });

  const robots = new RobotsService(cache as unknown as Model<RobotsCacheDocument>, fetcher);
  const gate = {
    crawlPolicyFor: async () => ({ rateLimitMs: 2_000, pageCap: 50, paused: false, blockedPaths: [] }),
    assertRequestAllowed: async (url: URL, ctx: GateContext) => {
      if (url.hostname !== SHOP) throw new CrawlDeniedError('cross_site', `${url.href} is outside ${SHOP}`);
      if (!ctx.checkRobots || options.robotsApply === false) return;
      const rules = await robots.rulesFor(url, { signal: ctx.signal, beforeRequest: async (hop) => ctx.throttle?.(hop) });
      if (!robots.isAllowed(rules, url.href)) throw new CrawlDeniedError('robots_disallowed', `robots.txt disallows ${url.pathname}`);
    },
  };
  const deps = {
    fetcher,
    gate,
    robots,
    rateLimiter: new DomainRateLimiter(redis as any),
    pageBudget: { consume: async () => true },
    settings: { get: async () => ({ extraNeverCrawlDomains: [] }) },
  } as unknown as PageLoaderDeps;

  const newLoader = (log: string[] = []) =>
    new PageLoader(deps, {
      runId: 'run',
      siteDomain: SHOP,
      signal: new AbortController().signal,
      resumesBetweenPages: options.resumesBetweenPages,
      log: (message) => void log.push(message),
    });

  // As the stage runner does it: a job handed back starts its stage again, with a new loader, after the wait.
  async function runStage<T>(stage: (loader: PageLoader) => Promise<T>, maxStarts = 5): Promise<{ result: T; starts: number; log: string[] }> {
    const log: string[] = [];
    for (let starts = 1; starts <= maxStarts; starts++) {
      try {
        return { result: await stage(newLoader(log)), starts, log };
      } catch (err) {
        if (!(err instanceof RateLimitDelayError)) throw err;
        await new Promise((resolve) => setTimeout(resolve, err.delayMs));
      }
    }
    throw new Error(`The stage was still starting over after ${maxStarts} starts and ${requests.length} requests`);
  }

  return { requests, robots, newLoader, runStage };
}

// Runs the promise with the clock moving on its own, so 10-second waits take no time.
async function settle<T>(promise: Promise<T>): Promise<T> {
  let done = false;
  const watched = promise.finally(() => (done = true));
  watched.catch(() => undefined);
  while (!done) await jest.advanceTimersByTimeAsync(500);
  return watched;
}

const spacing = (requests: { at: number }[]) => requests.slice(1).map((r, i) => r.at - requests[i].at);
const toHttps = (url: URL): Answer => (url.protocol === 'http:' ? { redirectTo: url.href.replace('http:', 'https:') } : { body: PAGE });

describe('waiting for a slow website’s rate limit', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('reads a website submitted as http:// that moves to https://', async () => {
    const site = website(toHttps);
    const { result, log } = await settle(site.runStage((loader) => loader.openWebsite(`http://${SHOP}/`)));
    expect(log).toEqual([]);
    expect(result.homepage?.finalUrl).toBe(`https://${SHOP}/`);
  });

  it('does so when robots.txt is set aside but its crawl delay is known', async () => {
    const site = website(toHttps, { robotsApply: false });
    await settle(site.robots.rulesFor(new URL(`https://${SHOP}/`)));
    jest.spyOn(site.robots, 'cachedRulesFor').mockImplementation(async (url) => ({ origin: url.origin, status: 'ok' as any, rules: ROBOTS, fetchedAt: new Date(0) }));
    site.requests.length = 0;

    const { result, starts } = await settle(site.runStage((loader) => loader.openWebsite(`http://${SHOP}/`)));
    expect(result.homepage?.finalUrl).toBe(`https://${SHOP}/`);
    expect(starts).toBe(1);
    expect(site.requests.map((r) => r.url)).toEqual([`http://${SHOP}/`, `https://${SHOP}/`]);
    // Waited for, not skipped: the website still gets the 10 seconds it asked for.
    expect(spacing(site.requests)[0]).toBeGreaterThanOrEqual(10_000);
  });

  it('goes on to the submitted page when the front page leads to another website', async () => {
    const site = website((url) => (url.pathname === '/' ? { redirectTo: 'https://elsewhere.test/' } : { body: PAGE }));
    const { result } = await settle(site.runStage((loader) => loader.openWebsite(`https://${SHOP}/order-now`)));
    expect(result.homepage?.finalUrl).toBe(`https://${SHOP}/order-now`);
    expect(site.requests.filter((r) => new URL(r.url).pathname === '/')).toHaveLength(1);
  });

  it('reads one sitemap after another', async () => {
    const site = website(() => ({ body: '<urlset/>', contentType: 'application/xml' }));
    const urls = [1, 2, 3].map((n) => `https://${SHOP}/sitemap-${n}.xml`);
    const { result } = await settle(
      site.runStage(async (loader) => {
        const texts: (string | null)[] = [];
        for (const url of urls) texts.push(await loader.fetchText(url, 'sitemap'));
        return texts;
      }),
    );
    expect(result).toEqual(['<urlset/>', '<urlset/>', '<urlset/>']);
    expect(spacing(site.requests.slice(1)).every((ms) => ms >= 10_000)).toBe(true);
  });

  it('still hands the job back between pages when the stage keeps the pages it has read', async () => {
    const site = website(toHttps, { resumesBetweenPages: true });
    const loader = site.newLoader();
    expect(await settle(loader.load(`https://${SHOP}/menu`))).not.toBeNull();
    const before = Date.now();
    await expect(settle(loader.load(`https://${SHOP}/offers`))).rejects.toBeInstanceOf(RateLimitDelayError);
    expect(Date.now() - before).toBeLessThan(2_000);

    // A redirect is part of one page: nothing is kept until it has been followed.
    await jest.advanceTimersByTimeAsync(10_000);
    expect(await settle(site.newLoader().load(`http://${SHOP}/deals`))).not.toBeNull();
  });

  it('never takes its own wait for a robots.txt that can’t be reached', async () => {
    const site = website(toHttps);
    const url = new URL(`https://${SHOP}/`);
    const busy = async () => {
      throw new RateLimitDelayError(8_000);
    };
    await expect(site.robots.rulesFor(url, { beforeRequest: busy })).rejects.toBeInstanceOf(RateLimitDelayError);
    // Nothing was recorded, so the next try reads the real rules instead of an hour of "disallow everything".
    expect(await site.robots.cachedRulesFor(url)).toBeNull();
    expect(site.robots.isAllowed(await site.robots.rulesFor(url), url.href)).toBe(true);
  });
});
