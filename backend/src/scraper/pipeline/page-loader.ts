import * as cheerio from 'cheerio';
import type { LoadedPage } from '../extraction/adapter.types';
import { CrawlDeniedError, CrawlGateService, GateContext, PAGE_LEVEL_DENIALS } from '../safety/crawl-gate.service';
import { FetchDeniedError, FetchFailedError } from '../safety/errors';
import { PageBudget } from '../safety/page-budget.service';
import { DomainRateLimiter } from '../safety/rate-limiter.service';
import { pageDirectives } from '../safety/robots-directives';
import { RobotsService } from '../safety/robots.service';
import { SafeFetchResult, SafeFetchService } from '../safety/safe-fetch.service';
import { normaliseUrl, pageKey, parseCrawlUrl, registrableDomainOf, siteDomainOf } from '../safety/url';
import { CRAWL_DEFAULTS } from '../scraper.constants';
import type { ScraperSettingsService } from '../review/scraper-settings.service';

export interface PageLoaderDeps {
  fetcher: SafeFetchService;
  gate: CrawlGateService;
  robots: RobotsService;
  rateLimiter: DomainRateLimiter;
  pageBudget: PageBudget;
  settings: ScraperSettingsService;
}

export interface PageLoaderContext {
  runId: string;
  siteDomain: string;
  adapterKey?: string;
  signal: AbortSignal;
  log: (message: string, data?: Record<string, unknown>) => void;
  // The stage keeps each page as it is read, so a job handed back carries on with the next page.
  resumesBetweenPages?: boolean;
}

// Failures that rule out one page but say nothing about the rest of the site.
const PAGE_LEVEL_FETCH_FAILURES = new Set(['content_type', 'too_large', 'decompression_ratio', 'unsupported_encoding', 'bad_encoding']);

/**
 * Loads pages for one job. Every hop passes the crawl gate and the per-domain rate limiter; each page
 * is fetched at most once per job and counts towards the run's page cap. Page bodies stay in memory.
 *
 * A long wait for the rate limit hands the job back only when nothing would be lost. Starting over repeats the
 * requests already made, which use up the slot the job was waiting for: it would hand itself back for ever.
 */
export class PageLoader {
  private readonly memo = new Map<string, Promise<LoadedPage | null>>();
  private readonly loaded = new Map<string, LoadedPage>();
  readonly skipped = new Map<string, string>();
  // Page keys that answered 404 or 410: for a recheck, the offer on that page is gone.
  readonly gone = new Set<string>();
  // Page keys that only redirect to another website, and the address there. That address is never requested.
  readonly leadsTo = new Map<string, string>();
  fetchedCount = 0;
  // A request has been made that starting over would repeat.
  private underway = false;

  // Pages loaded so far in this job, keyed by page key; their DOMs are still in memory.
  loadedPages(): Map<string, LoadedPage> {
    return new Map(this.loaded);
  }

  // A non-page document (sitemap) through the same gate and rate limit; not counted against the page cap.
  async fetchText(url: string, purpose: 'sitemap'): Promise<string | null> {
    const settings = await this.deps.settings.get();
    try {
      const response = await this.deps.fetcher.fetch(url, {
        purpose,
        signal: this.ctx.signal,
        extraNeverCrawlDomains: settings.extraNeverCrawlDomains,
        beforeRequest: async (hop) => {
          await this.deps.gate.assertRequestAllowed(hop, this.gateContext());
          await this.throttle(hop, true);
        },
      });
      return response.status >= 200 && response.status < 300 ? response.body : null;
    } catch (err) {
      if (err instanceof CrawlDeniedError && PAGE_LEVEL_DENIALS.has(err.denial)) return this.skip(url, err.message);
      if (err instanceof FetchFailedError && (PAGE_LEVEL_FETCH_FAILURES.has(err.code) || !err.retryable)) return this.skip(url, err.message);
      throw err;
    }
  }

  /**
   * An image (the takeaway's logo) through the same gate, robots.txt and rate limit; not counted against the page
   * cap. Null when it may not be fetched or isn't there: a missing logo never fails the run. A cancelled run, an
   * emergency stop or a paused website still stops it.
   *
   * Waits for the rate limit here from the first image on: this stage has already matched the businesses.
   */
  async fetchImage(url: string): Promise<Buffer | null> {
    const settings = await this.deps.settings.get();
    this.underway = true;
    try {
      const response = await this.deps.fetcher.fetch(url, {
        purpose: 'image',
        signal: this.ctx.signal,
        extraNeverCrawlDomains: settings.extraNeverCrawlDomains,
        beforeRequest: async (hop) => {
          await this.deps.gate.assertRequestAllowed(hop, {
            ...this.gateContext(),
            logo: true,
          });
          await this.throttle(hop, true);
        },
      });
      if (response.status < 200 || response.status >= 300 || !response.raw?.length) return this.skip(url, `answered ${response.status}`);
      return response.raw;
    } catch (err) {
      if (err instanceof CrawlDeniedError && !PAGE_LEVEL_DENIALS.has(err.denial)) throw err;
      if (err instanceof FetchDeniedError || err instanceof FetchFailedError) return this.skip(url, err.message);
      throw err;
    }
  }

  constructor(
    private readonly deps: PageLoaderDeps,
    private readonly ctx: PageLoaderContext,
  ) {}

  load(url: string): Promise<LoadedPage | null> {
    let key: string;
    try {
      key = pageKey(url);
    } catch {
      this.skip(url, 'invalid URL');
      return Promise.resolve(null);
    }
    let pending = this.memo.get(key);
    if (!pending) {
      pending = this.fetchPage(url, key);
      this.memo.set(key, pending);
    }
    return pending;
  }

  /**
   * The page a website is read from: its front page or, when that can't be used, the page that was submitted. A
   * branch's own address may only send visitors on to the brand's website, with its ordering pages deeper in.
   */
  async openWebsite(submittedUrl: string): Promise<{ frontPageUrl: string; homepageUrl: string; homepage: LoadedPage | null }> {
    const seedUrl = normaliseUrl(submittedUrl);
    const frontPageUrl = normaliseUrl('/', seedUrl);
    const frontPage = await this.load(frontPageUrl);
    if (frontPage || pageKey(seedUrl) === pageKey(frontPageUrl)) return { frontPageUrl, homepageUrl: frontPageUrl, homepage: frontPage };
    this.ctx.log(`Starting from the submitted page instead: ${seedUrl}`);
    return { frontPageUrl, homepageUrl: seedUrl, homepage: await this.load(seedUrl) };
  }

  private skip(url: string, reason: string): null {
    this.skipped.set(url, reason);
    this.ctx.log(`Skipped ${url}: ${reason}`);
    return null;
  }

  private gateContext(): GateContext {
    return {
      runId: this.ctx.runId,
      siteDomain: this.ctx.siteDomain,
      adapterKey: this.ctx.adapterKey,
      checkRobots: true,
      signal: this.ctx.signal,
      throttle: (hop) => this.throttle(hop),
    };
  }

  // robots.txt requests use the plain rate limit; page requests also honour a stricter Crawl-delay,
  // read from the cache the gate has just filled (never fetched here, which would recurse).
  private async throttle(url: URL, withCrawlDelay = false): Promise<void> {
    const policy = await this.deps.gate.crawlPolicyFor(url.hostname);
    let interval = policy.rateLimitMs;
    if (withCrawlDelay) {
      const robots = await this.deps.robots.cachedRulesFor(url);
      if (robots) interval = Math.max(interval, this.deps.robots.crawlDelayMs(robots) ?? 0);
    }
    await this.deps.rateLimiter.acquire(DomainRateLimiter.key(registrableDomainOf(url.hostname)), interval, {
      signal: this.ctx.signal,
      inlineMaxMs: this.underway ? CRAWL_DEFAULTS.inPlaceWaitMaxMs : CRAWL_DEFAULTS.inlineDelayMaxMs,
    });
    this.underway = true;
  }

  private async fetchPage(url: string, key: string): Promise<LoadedPage | null> {
    let target: URL;
    try {
      target = parseCrawlUrl(url);
    } catch (err) {
      return this.skip(url, (err as Error).message);
    }
    if (siteDomainOf(target.hostname) !== this.ctx.siteDomain) return this.skip(url, 'outside this website');

    const policy = await this.deps.gate.crawlPolicyFor(target.hostname);
    if (!(await this.deps.pageBudget.consume(this.ctx.runId, this.ctx.siteDomain, key, policy.pageCap))) {
      return this.skip(url, `page cap of ${policy.pageCap} reached`);
    }

    const settings = await this.deps.settings.get();
    if (this.ctx.resumesBetweenPages) this.underway = false;
    let response: SafeFetchResult;
    let lastHop = target;
    try {
      response = await this.deps.fetcher.fetch(target.toString(), {
        purpose: 'page',
        signal: this.ctx.signal,
        extraNeverCrawlDomains: settings.extraNeverCrawlDomains,
        beforeRequest: async (hop) => {
          lastHop = hop;
          await this.deps.gate.assertRequestAllowed(hop, this.gateContext());
          await this.throttle(hop, true);
        },
      });
    } catch (err) {
      if (err instanceof CrawlDeniedError && err.denial === 'cross_site' && siteDomainOf(lastHop.hostname) !== this.ctx.siteDomain) {
        this.leadsTo.set(key, lastHop.toString());
      }
      if (err instanceof CrawlDeniedError && PAGE_LEVEL_DENIALS.has(err.denial)) return this.skip(url, err.message);
      if (err instanceof FetchFailedError && PAGE_LEVEL_FETCH_FAILURES.has(err.code)) return this.skip(url, err.message);
      throw err;
    }
    this.fetchedCount++;

    if (response.status === 429 || response.status >= 500) {
      throw new FetchFailedError('http_status', `${url} returned HTTP ${response.status}`, true, response.status, response.retryAfterMs);
    }
    if (response.status === 404 || response.status === 410) this.gone.add(key);
    if (response.status >= 400) return this.skip(url, `HTTP ${response.status}`);

    const $ = cheerio.load(response.body);
    const directives = pageDirectives(response.headers, $);
    if (directives.noindex) return this.skip(url, 'noindex: page content may not be used');

    const page: LoadedPage = {
      url: target.toString(),
      finalUrl: response.finalUrl,
      status: response.status,
      title: $('title').first().text().trim() || undefined,
      html: response.body,
      $,
      nofollow: directives.nofollow,
      lastModified: response.lastModified && !Number.isNaN(response.lastModified.getTime()) ? response.lastModified : undefined,
      fetchedAt: new Date(),
    };
    this.loaded.set(key, page);
    return page;
  }
}
