import { getConnectionToken, getModelToken, MongooseModule } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import type Redis from 'ioredis';
import { Connection, Model, Types } from 'mongoose';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { deriveBusinessIdentity } from '../../src/common/business-identity';
import { StorageService } from '../../src/platform/storage.service';
import {
  AuthorisationSource,
  BranchMatchStatus,
  CandidateStatus,
  DomainAuthorisationStatus,
  ImportJobStatus,
  ImportJobType,
  ProviderPolicyStatus,
} from '../../src/common/scraper.enums';
import { botUserAgent } from '../../src/scraper/scraper.constants';
import { RunsService } from '../../src/scraper/queue/runs.service';
import { ScraperQueueService } from '../../src/scraper/queue/scraper-queue.service';
import { ScraperSettingsService } from '../../src/scraper/review/scraper-settings.service';
import { fixtureNetworkPolicy } from '../../src/scraper/safety/ssrf-policy';
import { registrableDomainOf } from '../../src/scraper/safety/url';
import { ScraperWorkerModule } from '../../src/scraper/scraper-worker.module';
import { CNAME_RESOLVER, HOST_RESOLVER, NETWORK_POLICY, REDIS_CLIENT } from '../../src/scraper/scraper.tokens';
import { Business } from '../../src/schemas/business.schema';
import { DomainCrawlConfig } from '../../src/schemas/domain-crawl-config.schema';
import { ExtractedOfferCandidate } from '../../src/schemas/extracted-offer-candidate.schema';
import { ImportJob } from '../../src/schemas/import-job.schema';
import { Offer } from '../../src/schemas/offer.schema';
import { ProviderPolicy } from '../../src/schemas/provider-policy.schema';
import { ScrapedWebsite } from '../../src/schemas/scraped-website.schema';
import { EVIDENCED_OFFER_FIELDS } from '../../src/scraper/extraction/adapter.types';
import { FIXTURE_SITES_DIR, FixtureServer, startFixtureServer, testResolver } from '../helpers/fixture-server';

const SITES = [
  'pizza-palace.test',
  'curry-house.test',
  'kebab-king.test',
  'ordernest-bella.test',
  'pizza-palace-friends.test',
  'fh-sultan.test',
  'g24-caspian.test',
  'fm-bayleaf.test',
  'mz-saltoven.test',
  'oy-ember.test',
  'robots-blocked.test',
];
const FEEDME_IMAGES = 'images.feedmeonline.co.uk';
const STAGE_ORDER = [
  ImportJobType.ANALYSE_SEED_WEBSITE,
  ImportJobType.DISCOVER_OFFER_PAGES,
  ImportJobType.EXTRACT_BUSINESS,
  ImportJobType.EXTRACT_OFFERS,
  ImportJobType.MATCH_BUSINESS,
  ImportJobType.DEDUPLICATE_OFFERS,
  ImportJobType.RECHECK_OFFER,
];

describe('scraping pipeline, end to end', () => {
  let server: FixtureServer;
  let moduleRef: TestingModule;
  let runs: RunsService;
  let queues: ScraperQueueService;
  let redis: Redis;
  let jobs: Model<ImportJob>;
  let sites: Model<ScrapedWebsite>;
  let candidates: Model<ExtractedOfferCandidate>;
  let offers: Model<Offer>;
  let businesses: Model<Business>;
  let configs: Model<DomainCrawlConfig>;
  let policies: Model<ProviderPolicy>;

  beforeAll(async () => {
    server = await startFixtureServer();
    moduleRef = await Test.createTestingModule({
      imports: [MongooseModule.forRoot(process.env.MONGODB_URI!), ScraperWorkerModule],
    })
      .overrideProvider(NETWORK_POLICY)
      .useValue(fixtureNetworkPolicy(new Set([...SITES, FEEDME_IMAGES])))
      .overrideProvider(HOST_RESOLVER)
      .useValue(testResolver({ [FEEDME_IMAGES]: ['127.0.0.1'] }))
      .overrideProvider(CNAME_RESOLVER)
      .useValue(async () => [])
      .compile();

    runs = moduleRef.get(RunsService);
    queues = moduleRef.get(ScraperQueueService);
    redis = moduleRef.get(REDIS_CLIENT);
    jobs = moduleRef.get(getModelToken(ImportJob.name));
    sites = moduleRef.get(getModelToken(ScrapedWebsite.name));
    candidates = moduleRef.get(getModelToken(ExtractedOfferCandidate.name));
    offers = moduleRef.get(getModelToken(Offer.name));
    businesses = moduleRef.get(getModelToken(Business.name));
    configs = moduleRef.get(getModelToken(DomainCrawlConfig.name));
    policies = moduleRef.get(getModelToken(ProviderPolicy.name));

    const connection = moduleRef.get<Connection>(getConnectionToken());
    await connection.dropDatabase();
    await Promise.all(Object.values(connection.models).map((m) => m.syncIndexes()));
    await redis.flushdb();
    await moduleRef.init();
  });

  afterAll(async () => {
    await moduleRef.close();
    await server.close();
  });

  beforeEach(async () => {
    server.reset();
    const connection = moduleRef.get<Connection>(getConnectionToken());
    for (const name of ['importjobs', 'scrapedwebsites', 'extractedoffercandidates', 'offers', 'businesses', 'domaincrawlconfigs', 'providerpolicies', 'robotscaches', 'domainoptouts']) {
      await connection.collection(name).deleteMany({});
    }
    for (const key of await redis.keys('scraper:*')) await redis.del(key);
    await queues.resumeAll();
    await moduleRef.get(ScraperSettingsService).update({ defaultRateLimitMs: 250, providerReviewRequired: false });
  });

  const authorise = (domain: string, extra: Record<string, unknown> = {}) =>
    sites.create({
      domain,
      registrableDomain: registrableDomainOf(domain),
      seedUrl: server.url(domain, '/'),
      authorisationStatus: DomainAuthorisationStatus.AUTHORISED,
      authorisationSource: AuthorisationSource.ADMIN_MANUAL,
      ...extra,
    });

  async function waitForRun(runId: Types.ObjectId, until: (stages: ImportJob[]) => boolean, timeoutMs = 60_000) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const stages = await jobs.find({ runId }).sort({ createdAt: 1 }).lean();
      if (until(stages)) return stages;
      if (Date.now() > deadline) {
        throw new Error(`Run did not settle: ${JSON.stringify(stages.map((s) => ({ type: s.type, status: s.status, logs: s.logs.slice(-3), errors: s.errorLog })))}`);
      }
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  const finished = (stages: ImportJob[]) =>
    stages.some((s) => s.type === ImportJobType.RECHECK_OFFER && s.status === ImportJobStatus.COMPLETED) ||
    stages.some((s) => [ImportJobStatus.FAILED, ImportJobStatus.DEAD_LETTERED, ImportJobStatus.CANCELLED].includes(s.status)) ||
    stages.some((s) => s.status === ImportJobStatus.COMPLETED && (s.resultCounts as Record<string, number>)?.held);

  it('runs every stage, matches the business and queues evidenced candidates without publishing anything', async () => {
    const listing = await businesses.create({
      name: 'Pizza Palace',
      slug: 'pizza-palace-leeds',
      postcode: 'LS1 4AP',
      phone: '0113 496 0123',
      ...deriveBusinessIdentity({ name: 'Pizza Palace', postcode: 'LS1 4AP', phone: '0113 496 0123' }),
    });
    const site = await authorise('pizza-palace.test');

    const { job, created } = await runs.startRun(site);
    expect(created).toBe(true);
    // The last stage is marked completed just before the run's hand-over data is cleared: wait for both
    const stages = await waitForRun(job.runId, (all) => finished(all) && all.every((s) => s.output === undefined));

    expect(stages.map((s) => s.type)).toEqual(STAGE_ORDER);
    expect(stages.every((s) => s.status === ImportJobStatus.COMPLETED)).toBe(true);
    expect(stages.every((s) => s.output === undefined && s.activeKey === undefined)).toBe(true);

    const stored = await sites.findById(site._id).lean();
    expect(stored).toMatchObject({ adapterId: 'generic-jsonld', adapterVersion: '1.0.0', failureCount: 0, robots: { status: 'ok' } });
    expect(stored!.businesses).toHaveLength(1);
    expect(stored!.businesses[0]).toMatchObject({
      branchPath: '/',
      matchStatus: BranchMatchStatus.AUTO_MATCHED,
      businessRef: listing._id,
    });
    // servesCuisine, the title and the menu's "Pizzas" heading
    expect(stored!.businesses[0].extracted?.cuisines?.[0]).toMatchObject({ key: 'pizza', label: 'Pizza', likely: true });
    expect(stored!.businesses[0].extracted!.cuisines![0].evidence.map((e) => e.method)).toContain('jsonld:servesCuisine');

    const discovered = await sites.findOne({ domain: 'pizza-palace-friends.test' }).lean();
    expect(discovered?.authorisationStatus).toBe(DomainAuthorisationStatus.PENDING_AUTHORISATION);
    expect(await sites.exists({ domain: 'facebook.com' })).toBeNull();
    expect(server.requestsFor('pizza-palace-friends.test')).toHaveLength(0);

    const found = await candidates.find({ scrapedWebsiteRef: site._id }).lean();
    expect(found.length).toBeGreaterThanOrEqual(5);
    const titles = found.map((c) => c.title);
    expect(titles.join(' | ')).toMatch(/20% off online orders/);
    for (const candidate of found) {
      expect(candidate).toMatchObject({ adapterId: 'generic-jsonld', adapterVersion: '1.0.0', domain: 'pizza-palace.test' });
      for (const field of EVIDENCED_OFFER_FIELDS) {
        const value = (candidate as any)[field];
        if (value === undefined || value === null || (Array.isArray(value) && value.length === 0)) continue;
        expect(candidate.evidence[field]?.text).toBeTruthy();
      }
    }
    const christmas = found.find((c) => /mince pie/i.test(c.title));
    expect(christmas?.status).toBe(CandidateStatus.FAILED_EXTRACTION);
    expect(christmas?.confidenceScore).toBeLessThan(40);
    const structured = found.find((c) => /20% off online orders/.test(c.title));
    expect(structured?.status).toBe(CandidateStatus.PENDING_REVIEW);
    expect(structured?.confidenceScore).toBeGreaterThanOrEqual(70);

    expect(await offers.countDocuments()).toBe(0);

    const requested = server.requestsFor('pizza-palace.test');
    expect(requested.every((r) => r.userAgent === botUserAgent())).toBe(true);
    const paths = requested.map((r) => r.path.split('?')[0]);
    expect(paths).not.toContain('/login');
    expect(paths).not.toContain('/basket');
    const pageFetches = paths.filter((p) => p !== '/robots.txt');
    expect(new Set(pageFetches).size).toBe(pageFetches.length);
  });

  it('puts the opening hours on a matched listing, unless someone has set them', async () => {
    const details = { name: 'Curry House', postcode: 'S1 4GF', phone: '0114 496 0456' };
    const listing = await businesses.create({ ...details, slug: 'curry-house', ...deriveBusinessIdentity(details) });
    const site = await authorise('curry-house.test');
    await waitForRun((await runs.startRun(site)).job.runId, finished);
    const after = await businesses.findById(listing._id).lean();
    expect(after).toMatchObject({ openingHoursSource: 'website', openingHours: { monday: '17:00–23:00', sunday: '17:00–23:00' } });

    await businesses.updateOne({ _id: listing._id }, { $set: { openingHours: { monday: 'Closed' }, openingHoursSource: 'manual' } });
    await waitForRun((await runs.startRun((await sites.findById(site._id))!)).job.runId, finished);
    expect((await businesses.findById(listing._id).lean())?.openingHours).toEqual({ monday: 'Closed' });
  });

  it('puts the logo from the homepage on a matched listing, fetched once, and never over one a person set or took off', async () => {
    const logo = await sharp({ create: { width: 300, height: 300, channels: 3, background: { r: 200, g: 20, b: 20 } } }).png().toBuffer();
    server.route('curry-house.test', '/img/logo.png', (_req, res) => res.writeHead(200, { 'Content-Type': 'image/png' }).end(logo));
    const details = { name: 'Curry House', postcode: 'S1 4GF', phone: '0114 496 0456' };
    const listing = await businesses.create({ ...details, slug: 'curry-house', ...deriveBusinessIdentity(details) });
    const site = await authorise('curry-house.test');
    const check = async () => waitForRun((await runs.startRun((await sites.findById(site._id))!)).job.runId, finished);
    const logoFetches = () => server.requestsFor('curry-house.test').filter((r) => r.path === '/img/logo.png').length;
    const current = async () => (await businesses.findById(listing._id).lean())!;

    const stages = await check();
    const taken = await current();
    expect(taken).toMatchObject({ logoSource: 'website', logoSourceUrl: server.url('curry-house.test', '/img/logo.png') });
    expect(taken.logoUrl).toMatch(/^\/api\/files\/public\/\d{4}\/\d{2}\/[a-f0-9]{32}\.png$/);
    const storage = moduleRef.get(StorageService);
    const copy = await storage.read(storage.keyFromUrl(taken.logoUrl)!);
    expect(await sharp(copy.buffer).metadata()).toMatchObject({ format: 'png', width: 300, height: 300 });
    expect(stages.find((s) => s.type === ImportJobType.MATCH_BUSINESS)?.resultCounts).toMatchObject({ logosUpdated: 1 });
    expect(server.requestsFor('curry-house.test').every((r) => r.userAgent === botUserAgent())).toBe(true);

    // The website still shows the same logo: nothing is fetched again
    await check();
    expect(logoFetches()).toBe(1);
    expect((await current()).logoUrl).toBe(taken.logoUrl);

    // Taken off by a person (businesses.service): not taken again
    await businesses.updateOne({ _id: listing._id }, { $unset: { logoUrl: 1, logoSource: 1, logoSourceUrl: 1 }, $set: { logoRejectedUrl: taken.logoSourceUrl } });
    await check();
    expect((await current()).logoUrl).toBeUndefined();

    // A logo a person uploaded is never replaced
    const uploaded = `/api/files/public/2026/12/${'a'.repeat(32)}.png`;
    await businesses.updateOne({ _id: listing._id }, { $set: { logoUrl: uploaded }, $unset: { logoRejectedUrl: 1 } });
    await check();
    expect(await current()).toMatchObject({ logoUrl: uploaded });
    expect((await current()).logoSource).toBeUndefined();
    expect(logoFetches()).toBe(1);
  });

  it('finishes, with the logo, on a slow website whose first image is only second best', async () => {
    const host = 'curry-house.test';
    const wordmark = await sharp({ create: { width: 600, height: 120, channels: 3, background: { r: 200, g: 20, b: 20 } } }).png().toBuffer();
    server.route(host, '/img/logo.png', (_req, res) => res.writeHead(200, { 'Content-Type': 'image/png' }).end(wordmark));
    server.route(host, '/', (_req, res) =>
      res.writeHead(200, { 'Content-Type': 'text/html' }).end(
        '<html><head><title>Curry House</title><link rel="apple-touch-icon" href="/icon.png"></head><body><header><img class="logo" src="/img/logo.png" alt="Curry House"></header><footer>Curry House, 1 Fixture Street, Sheffield S1 4GF. Tel 0114 496 0456</footer></body></html>',
      ),
    );
    // Slower than a job waits for a page before it hands itself back (CRAWL_DEFAULTS.inlineDelayMaxMs)
    await configs.create({ domain: host, rateLimitMs: 2_500, pageCap: 1 });
    const details = { name: 'Curry House', postcode: 'S1 4GF', phone: '0114 496 0456' };
    const listing = await businesses.create({ ...details, slug: 'curry-house', ...deriveBusinessIdentity(details) });

    const stages = await waitForRun((await runs.startRun(await authorise(host))).job.runId, finished);
    expect(stages.map((s) => s.type)).toEqual(STAGE_ORDER);
    expect((await businesses.findById(listing._id).lean())!.logoSourceUrl).toBe(server.url(host, '/img/logo.png'));
    const images = server.requestsFor(host).map((r) => r.path).filter((p) => p.endsWith('.png'));
    expect(images).toEqual(['/img/logo.png', '/icon.png']);
  });

  it("takes a logo from the ordering platform's image host only once an admin has allowed the platform", async () => {
    const host = 'fm-bayleaf.test';
    const logo = await sharp({ create: { width: 300, height: 300, channels: 3, background: { r: 20, g: 120, b: 20 } } }).png().toBuffer();
    const homepage = readFileSync(path.join(FIXTURE_SITES_DIR, host, 'index.html'), 'utf8').replace(
      `https://s3.eu-west-1.amazonaws.com/${FEEDME_IMAGES}/logos/90001.png`,
      server.url(FEEDME_IMAGES, '/logos/90001.png'),
    );
    server.route(host, '/', (_req, res) => res.writeHead(200, { 'Content-Type': 'text/html' }).end(homepage));
    server.route(FEEDME_IMAGES, '/logos/90001.png', (_req, res) => res.writeHead(200, { 'Content-Type': 'image/png' }).end(logo));
    const site = await authorise(host);
    const check = async () => waitForRun((await runs.startRun((await sites.findById(site._id))!)).job.runId, finished);

    const [analysed] = await check();
    expect(analysed.resultCounts).toMatchObject({ logoCandidates: 0 });
    expect(analysed.logs.map((l) => l.message)).toContainEqual(expect.stringMatching(/image host, which is read only once FeedMeOnline's provider policy is allowed/));
    expect(server.requestsFor(FEEDME_IMAGES)).toEqual([]);

    const listing = await businesses.create({ name: 'Bay Leaf Pizza', slug: 'bay-leaf-pizza', postcode: 'B19 9ZZ', ...deriveBusinessIdentity({ name: 'Bay Leaf Pizza', postcode: 'B19 9ZZ' }) });
    const branch = (await sites.findById(site._id).lean())!.businesses[0];
    await sites.updateOne(
      { _id: site._id, 'businesses.branchPath': branch.branchPath },
      { $set: { 'businesses.$.matchStatus': BranchMatchStatus.CONFIRMED, 'businesses.$.businessRef': listing._id } },
    );
    await policies.updateOne({ name: 'FeedMeOnline' }, { $set: { status: ProviderPolicyStatus.ALLOWED } });
    await check();
    expect(await businesses.findById(listing._id).lean()).toMatchObject({ logoSource: 'website', logoSourceUrl: server.url(FEEDME_IMAGES, '/logos/90001.png') });
    expect(server.requestsFor(FEEDME_IMAGES).map((r) => r.path)).toEqual(['/robots.txt', '/logos/90001.png']);
    // Fetching from it doesn't make it a website to import
    expect(await sites.exists({ domain: FEEDME_IMAGES })).toBeNull();
  });

  it('merges a second run into the same candidates instead of duplicating them', async () => {
    const site = await authorise('curry-house.test');
    const first = await runs.startRun(site);
    await waitForRun(first.job.runId, finished);
    const before = await candidates.find({ scrapedWebsiteRef: site._id }).lean();
    expect(before.length).toBeGreaterThanOrEqual(5);
    // The site had no matching listing, so the branch waits for an admin.
    expect((await sites.findById(site._id).lean())!.businesses[0].matchStatus).toBe(BranchMatchStatus.NEW_BUSINESS_PROPOSED);

    const second = await runs.startRun(site);
    await waitForRun(second.job.runId, finished);
    const after = await candidates.find({ scrapedWebsiteRef: site._id }).lean();
    expect(after).toHaveLength(before.length);
    expect(after.every((c) => String(c.runRef) === String(second.job.runId))).toBe(true);
  });

  it('gives page text a deletion date only on a find that failed, and reads it again for one that lost it', async () => {
    const site = await authorise('pizza-palace.test');
    await waitForRun((await runs.startRun(site)).job.runId, finished);
    const found = await candidates.find();
    const [passing, redacted] = found.filter((c) => c.status === CandidateStatus.PENDING_REVIEW && c.evidence.title && c.evidence.offerType);
    const failing = found.find((c) => c.status === CandidateStatus.FAILED_EXTRACTION)!;
    const past = new Date(Date.now() - 1000);

    // Both failed 90 days ago; the second has had its text deleted, and an admin had set its offer type
    await passing.set({ status: CandidateStatus.FAILED_EXTRACTION, excerptsRedactAfter: past }).save();
    await redacted
      .set({
        status: CandidateStatus.FAILED_EXTRACTION,
        excerptsRedactAfter: past,
        excerptsRedactedAt: past,
        evidence: {},
        sources: redacted.sources.map((s) => ({ url: s.url, pageTitle: s.pageTitle, checkedAt: s.checkedAt, excerpt: '' })),
        edits: [{ field: 'offerType', editedBy: new Types.ObjectId(), editedAt: past }],
      })
      .save();
    // Scores as failed, but the business has been asked about it
    await failing.set({ status: CandidateStatus.AWAITING_MERCHANT_CONFIRMATION, excerptsRedactAfter: undefined }).save();

    await waitForRun((await runs.startRun(site)).job.runId, finished);
    expect(await candidates.countDocuments()).toBe(found.length);
    const after = async (id: Types.ObjectId) => (await candidates.findById(id).lean())!;

    expect(await after(passing._id)).toMatchObject({ status: CandidateStatus.PENDING_REVIEW, evidence: { title: { text: expect.stringMatching(/./) } } });
    expect(await after(passing._id)).not.toHaveProperty('excerptsRedactAfter');

    const restored = await after(redacted._id);
    expect(restored).toMatchObject({ status: CandidateStatus.PENDING_REVIEW, evidence: { title: { text: expect.stringMatching(/./) } } });
    expect(restored.evidence).not.toHaveProperty('offerType');
    expect(restored.sources.map((s) => s.url).sort()).toEqual(redacted.sources.map((s) => s.url).sort());
    expect(restored.sources.every((s) => s.excerpt)).toBe(true);
    expect(restored).not.toHaveProperty('excerptsRedactAfter');
    expect(restored).not.toHaveProperty('excerptsRedactedAt');

    expect((await after(failing._id)).status).toBe(CandidateStatus.AWAITING_MERCHANT_CONFIRMATION);
    expect(await after(failing._id)).not.toHaveProperty('excerptsRedactAfter');
  });

  it('does not start a second run for a website while one is active', async () => {
    const site = await authorise('kebab-king.test');
    await configs.create({ domain: 'kebab-king.test', rateLimitMs: 1_000 });
    const first = await runs.startRun(site);
    const again = await runs.startRun(site);
    expect(again.created).toBe(false);
    expect(String(again.job.runId)).toBe(String(first.job.runId));
    await runs.cancelRun(String(first.job.runId));
  });

  it('cancels a run cooperatively: no further requests and no candidates', async () => {
    const site = await authorise('kebab-king.test');
    await configs.create({ domain: 'kebab-king.test', rateLimitMs: 1_500 });
    const { job } = await runs.startRun(site);
    await waitForRun(job.runId, (stages) => stages.some((s) => s.type === ImportJobType.EXTRACT_BUSINESS));

    await runs.cancelRun(String(job.runId));
    const stages = await waitForRun(job.runId, (all) => all.every((s) => s.status !== ImportJobStatus.RUNNING && s.status !== ImportJobStatus.QUEUED && s.status !== ImportJobStatus.DELAYED));
    expect(stages.some((s) => s.status === ImportJobStatus.CANCELLED)).toBe(true);
    const requestsAtCancel = server.requestsFor('kebab-king.test').length;
    await new Promise((r) => setTimeout(r, 3_000));
    expect(server.requestsFor('kebab-king.test').length).toBe(requestsAtCancel);
    expect(await candidates.countDocuments({ scrapedWebsiteRef: site._id })).toBe(0);
    expect(stages.map((s) => s.type)).not.toContain(ImportJobType.DEDUPLICATE_OFFERS);
  });

  it('halts everything on emergency stop and carries on after resume', async () => {
    const site = await authorise('curry-house.test');
    await configs.create({ domain: 'curry-house.test', rateLimitMs: 1_000 });
    const { job } = await runs.startRun(site);
    await waitForRun(job.runId, (stages) => stages.some((s) => s.type === ImportJobType.DISCOVER_OFFER_PAGES));

    await runs.emergencyStop();
    expect(await queues.isPaused()).toBe(true);
    await new Promise((r) => setTimeout(r, 1_500));
    const requestsWhileHalted = server.requestsFor('curry-house.test').length;
    await new Promise((r) => setTimeout(r, 2_500));
    expect(server.requestsFor('curry-house.test').length).toBe(requestsWhileHalted);

    await runs.resume();
    // Halted jobs re-check a minute later; promote them now to keep the test short.
    for (const name of ['scraper-fetch', 'scraper-process']) {
      for (const delayed of await queues.queue(name).getDelayed()) await delayed.promote();
    }
    const stages = await waitForRun(job.runId, finished, 90_000);
    expect(stages.map((s) => s.type)).toEqual(STAGE_ORDER);
  });

  it('holds a site on a blocked provider, or an unknown one while provider review is on, after fetching only the homepage', async () => {
    const policy = await policies.create({ name: 'OrderNest', status: ProviderPolicyStatus.BLOCKED, detection: { generatorPatterns: ['OrderNest Sites'] } });
    const site = await authorise('ordernest-bella.test');
    const stages = await waitForRun((await runs.startRun(site)).job.runId, finished);

    expect(stages).toHaveLength(1);
    expect(stages[0].logs.map((l) => l.message).join(' ')).toMatch(/OrderNest, whose policy is blocked; held for provider review/);
    expect((await sites.findById(site._id).lean())?.authorisationStatus).toBe(DomainAuthorisationStatus.AWAITING_PROVIDER_REVIEW);
    expect(server.requestsFor('ordernest-bella.test').map((r) => r.path)).toEqual(['/robots.txt', '/']);
    expect(await candidates.countDocuments()).toBe(0);

    // Unknown is only a reason to hold when an admin has turned provider review on.
    await moduleRef.get(ScraperSettingsService).update({ providerReviewRequired: true });
    await policies.updateOne({ _id: policy._id }, { $set: { status: ProviderPolicyStatus.UNKNOWN } });
    // As a newly submitted site: one already linked to the provider would be refused by the gate before any request.
    await sites.updateOne({ _id: site._id }, { $set: { authorisationStatus: DomainAuthorisationStatus.AUTHORISED }, $unset: { providerRef: 1 } });
    const again = await waitForRun((await runs.startRun(site)).job.runId, finished);
    expect(again).toHaveLength(1);
    expect(again[0].logs.map((l) => l.message).join(' ')).toMatch(/whose policy is unknown; held for provider review/);
    expect(await candidates.countDocuments()).toBe(0);
  });

  it('reads a Foodhub or Grub24 website’s offers from the page data straight away, recording the platform', async () => {
    for (const [host, platform, adapterId, offers] of [
      ['fh-sultan.test', 'Foodhub', 'provider-foodhub', 4],
      ['g24-caspian.test', 'Grub24', 'provider-grub24', 4],
    ] as const) {
      const site = await authorise(host);
      const imported = await waitForRun((await runs.startRun(site)).job.runId, finished);
      expect(imported.map((s) => s.type)).toEqual(STAGE_ORDER);
      const policy = await policies.findOne({ name: platform }).lean();
      expect(policy).toMatchObject({ status: ProviderPolicyStatus.UNKNOWN, autoCreated: true });
      expect(await sites.findById(site._id).lean()).toMatchObject({ adapterId, providerRef: policy!._id, authorisationStatus: DomainAuthorisationStatus.AUTHORISED });
      const found = await candidates.find({ domain: host }).lean();
      expect(found).toHaveLength(offers);
      expect(found.filter((c) => c.status !== CandidateStatus.PENDING_REVIEW).map((c) => c.title)).toEqual([]);
      expect(found.every((c) => c.adapterId === adapterId && c.evidence.title.method.startsWith(`provider:${adapterId}@`))).toBe(true);
    }
  });

  it('reads a FeedMeOnline website’s offers ribbon and menu deals, and never the platform directory its sitemap lists', async () => {
    const host = 'fm-bayleaf.test';
    const menuPath = '/takeaways/Birmingham/B19/bay-leaf-pizza/menu';
    const site = await authorise(host);
    const imported = await waitForRun((await runs.startRun(site)).job.runId, finished);
    expect(imported.map((s) => s.type)).toEqual(STAGE_ORDER);
    const policy = await policies.findOne({ name: 'FeedMeOnline' }).lean();
    expect(policy).toMatchObject({ status: ProviderPolicyStatus.UNKNOWN, autoCreated: true });
    expect(await sites.findById(site._id).lean()).toMatchObject({ adapterId: 'provider-feedme', providerRef: policy!._id });

    const found = await candidates.find({ domain: host }).lean();
    // The ribbon is on the homepage and the menu page: one candidate for each offer.
    expect(found.map((c) => c.title).sort()).toEqual(
      [
        'Spend over £30, get 25% off',
        '15% off delivery orders',
        'Buy 1 Get 1 Free: Buy any extra large pizza get a regular pizza free',
        'Small Double Pizza Offer: Buy any 2 small pizzas',
        'Meal Deal For 2: Any 2 regular pizzas, 2 fries and 2 cans of drink',
        '2x Large Pizzas',
        '7" Pizza',
        'Late Night Kebab Deal: Large donner kebab, chips and a can of drink',
      ].sort(),
    );
    expect(found.filter((c) => c.status !== CandidateStatus.PENDING_REVIEW).map((c) => c.title)).toEqual([]);
    expect(found.every((c) => c.adapterId === 'provider-feedme' && c.evidence.title.method.startsWith('provider:provider-feedme@'))).toBe(true);

    // The site's sitemap lists other takeaways and postcode searches under its own domain; none of them is read.
    const paths = server.requestsFor(host).map((r) => r.path);
    expect(paths).toEqual(expect.arrayContaining(['/seo/sitemap.xml', menuPath]));
    expect(paths.filter((p) => /^\/(?:takeaways|search)\//.test(p) && p !== menuPath)).toEqual([]);
  });

  it('reads a Mealzo website whose homepage needs its session cookie, and its 10% discount once', async () => {
    const host = 'mz-saltoven.test';
    // As on Mealzo's servers: the homepage redirects to /Home and back until the visitor returns the session cookie.
    const homepage = readFileSync(path.join(FIXTURE_SITES_DIR, host, 'index.html'), 'utf8');
    server.route(host, '/', (req, res) =>
      /ASP\.NET_SessionId=/.test(req.headers.cookie ?? '')
        ? res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(homepage)
        : res.writeHead(302, { Location: '/Home', 'Set-Cookie': 'ASP.NET_SessionId=fixture; path=/; HttpOnly; SameSite=Lax' }).end(),
    );
    server.route(host, '/Home', (_req, res) => res.writeHead(301, { Location: '/' }).end());

    const site = await authorise(host);
    const imported = await waitForRun((await runs.startRun(site)).job.runId, finished);
    expect(imported.map((s) => s.type)).toEqual(STAGE_ORDER);
    const policy = await policies.findOne({ name: 'Mealzo' }).lean();
    expect(policy).toMatchObject({ status: ProviderPolicyStatus.UNKNOWN, autoCreated: true });
    expect(await sites.findById(site._id).lean()).toMatchObject({ adapterId: 'provider-mealzo', providerRef: policy!._id });

    const found = await candidates.find({ domain: host }).lean();
    // The homepage and the menu announce the 10% too; the Deals page is where its conditions are.
    expect(found.map((c) => c.title).sort()).toEqual(
      [
        '10% Discount On Online Orders',
        'Weekend Special: Get £5 off collection orders over £30',
        '9" Pizza Meal: Any Classic 9" Pizza With Fries & Drink',
        'Any 2 Special Pizzas',
        'Buy 1 Get 1 Free: On any 12" pizza',
      ].sort(),
    );
    expect(found.every((c) => c.adapterId === 'provider-mealzo' && c.evidence.title.method.startsWith('provider:provider-mealzo@'))).toBe(true);
    // One menu, read once; the account pages never.
    const paths = server.requestsFor(host).map((r) => r.path);
    expect(paths.filter((p) => /^\/menu/i.test(p))).toEqual(['/Menu']);
    expect(paths.filter((p) => /account/i.test(p))).toEqual([]);
  });

  it('starts from the submitted page when the website’s own address leads to another website', async () => {
    const host = 'mz-saltoven.test';
    server.route(host, '/', (_req, res) => res.writeHead(302, { Location: server.url('pizza-palace.test', '/') }).end());

    // The bare address has nothing to read, and the other website isn't read in its place.
    const bare = await authorise(host);
    const held = await waitForRun((await runs.startRun(bare)).job.runId, finished);
    expect(held.map((s) => s.type)).toEqual([ImportJobType.ANALYSE_SEED_WEBSITE]);
    expect(held[0].logs.map((l) => l.message)).toContainEqual(expect.stringMatching(/^The homepage could not be used: .* is on pizza-palace\.test/));
    await sites.deleteMany({});

    const site = await authorise(host, { seedUrl: server.url(host, '/Deals') });
    server.requests.length = 0;
    const imported = await waitForRun((await runs.startRun(site)).job.runId, finished);
    expect(imported.map((s) => s.type)).toEqual(STAGE_ORDER);
    const stored = await sites.findById(site._id).lean();
    expect(stored).toMatchObject({ adapterId: 'provider-mealzo', failureCount: 0 });
    // Customers sent to the bare address would end up on the other website, so the takeaway's website is that page.
    expect(stored!.businesses.map((b) => b.extracted?.website)).toEqual([server.url(host, '/Deals')]);
    expect(stored!.businesses[0].extracted!.evidence.website).toMatchObject({
      method: 'submitted_page',
      text: `${server.url(host, '/')} leads to ${server.url('pizza-palace.test', '/')}`,
    });
    const titles = (await candidates.find({ domain: host }).lean()).map((c) => c.title);
    expect(titles).toEqual(expect.arrayContaining(['10% Discount On Online Orders', 'Any 2 Special Pizzas']));
    // Its links back to that address aren't followed.
    expect(server.requestsFor(host).filter((r) => r.path === '/')).toHaveLength(1);
    expect(server.requestsFor('pizza-palace.test')).toEqual([]);
  });

  it('keeps the website’s own address when it works, or is only unavailable to the robot', async () => {
    const host = 'mz-saltoven.test';
    const websiteOf = async () => {
      const site = await authorise(host, { seedUrl: server.url(host, '/Deals') });
      await waitForRun((await runs.startRun(site)).job.runId, finished);
      const stored = await sites.findById(site._id).lean();
      await sites.deleteMany({});
      return stored!.businesses.map((b) => b.extracted?.website);
    };
    expect(await websiteOf()).toEqual([server.url(host, '/')]);
    server.route(host, '/', (_req, res) => res.writeHead(403, { 'Content-Type': 'text/html' }).end('Forbidden'));
    expect(await websiteOf()).toEqual([server.url(host, '/')]);
  });

  it('reads an OrderYoyo website from the data its pages carry, without calling the platform’s API', async () => {
    const host = 'oy-ember.test';
    const site = await authorise(host);
    const imported = await waitForRun((await runs.startRun(site)).job.runId, finished);
    expect(imported.map((s) => s.type)).toEqual(STAGE_ORDER);
    const policy = await policies.findOne({ name: 'OrderYoyo' }).lean();
    expect(policy).toMatchObject({ status: ProviderPolicyStatus.UNKNOWN, autoCreated: true });
    expect(await sites.findById(site._id).lean()).toMatchObject({ adapterId: 'provider-orderyoyo', providerRef: policy!._id });

    const found = await candidates.find({ domain: host }).lean();
    expect(found.map((c) => c.title).sort()).toEqual(
      [
        '10% off your first order',
        'Collection orders get a free dip',
        'Free delivery on orders over £20',
        'Free product on orders over £30',
        '20% off Pizzas, Burgers',
        'Ember Feast One: 1 Large pizza, 1 regular fries, 1.5ltr drink',
        'Ember Feast Two: Any 2 large pizzas & free bottle of drink',
        'Buy 1 Get 1 Free: On any 12" pizza',
        'Wrap Meal: Any wrap with fries and a drink',
      ].sort(),
    );
    const paths = server.requestsFor(host).map((r) => r.path);
    expect(paths.filter((p) => p.startsWith('/ember-grill'))).toEqual(['/ember-grill']);
    expect(paths.filter((p) => p.startsWith('/oyy-api'))).toEqual([]);
  });

  it('reads a website that disallows the bot only once the owner’s consent is recorded, and says so in the run log', async () => {
    const host = 'robots-blocked.test';
    const site = await authorise(host);
    const refused = await waitForRun((await runs.startRun(site)).job.runId, finished);
    expect(refused.map((s) => s.type)).toEqual([ImportJobType.ANALYSE_SEED_WEBSITE]);
    expect(refused[0].logs.map((l) => l.message).join(' ')).toMatch(/robots\.txt disallows \//);
    // Only robots.txt itself was requested, and nothing was extracted.
    expect(server.requestsFor(host).map((r) => r.path)).toEqual(['/robots.txt']);
    expect(await candidates.countDocuments()).toBe(0);

    const note = 'Owner replied "yes" to our message on 2026-09-19';
    await sites.updateOne({ _id: site._id }, { $set: { robotsOverride: { note, recordedBy: new Types.ObjectId(), recordedAt: new Date() } } });
    server.reset();
    const imported = await waitForRun((await runs.startRun(site)).job.runId, finished);
    expect(imported.map((s) => s.type)).toEqual(STAGE_ORDER);
    const analyse = imported[0].logs.find((l) => /robots\.txt is not applied/.test(l.message));
    expect(analyse?.data).toMatchObject({ agreedNote: note });
    // It reads the pages a visitor sees, at the normal rate, and says so as the same bot.
    expect(server.requestsFor(host).every((r) => r.userAgent?.startsWith('TruOffersBot/1.0'))).toBe(true);
    const found = await candidates.find({ domain: host }).lean();
    expect(found.map((c) => c.title)).toEqual(expect.arrayContaining([expect.stringMatching(/free fries/i)]));
  });

  it('reads a website that disallows the bot when its provider’s written agreement covers it, and says which', async () => {
    const host = 'robots-blocked.test';
    const policy = await policies.create({
      name: 'Fictional Platform',
      status: ProviderPolicyStatus.ALLOWED,
      basis: 'written_agreement',
      agreementReference: 'FP-2026-01',
      robotsOverride: { note: 'Section 4 of the agreement lets us read client websites automatically', recordedBy: new Types.ObjectId(), recordedAt: new Date() },
    });
    const site = await authorise(host, { providerRef: policy._id });
    const imported = await waitForRun((await runs.startRun(site)).job.runId, finished);
    expect(imported.map((s) => s.type)).toEqual(STAGE_ORDER);
    const line = imported[0].logs.find((l) => /robots\.txt is not applied/.test(l.message));
    expect(line?.message).toMatch(/Fictional Platform's written agreement covers reading its websites/);
    expect(line?.data).toMatchObject({ agreedNote: 'Section 4 of the agreement lets us read client websites automatically' });
    expect((await candidates.find({ domain: host }).lean()).map((c) => c.title)).toEqual(expect.arrayContaining([expect.stringMatching(/free fries/i)]));

    // Withdraw the agreement and the next run is bound by robots.txt again.
    await policies.updateOne({ _id: policy._id }, { $set: { status: ProviderPolicyStatus.BLOCKED } });
    await sites.updateOne({ _id: site._id }, { $set: { authorisationStatus: DomainAuthorisationStatus.AUTHORISED } });
    server.reset();
    const refused = await waitForRun((await runs.startRun(site)).job.runId, finished);
    expect(server.requestsFor(host).map((r) => r.path).filter((p) => p !== '/robots.txt')).toEqual([]);
    expect(refused.some((s) => s.type === ImportJobType.EXTRACT_OFFERS)).toBe(false);
  });

  it('never contacts a domain that is pending authorisation', async () => {
    const site = await authorise('pizza-palace-friends.test', { authorisationStatus: DomainAuthorisationStatus.PENDING_AUTHORISATION });
    const { job } = await runs.startRun(site);
    const stages = await waitForRun(job.runId, finished);
    expect(stages[0].status).toBe(ImportJobStatus.FAILED);
    expect(stages[0].errorLog[0].message).toMatch(/awaiting admin authorisation/);
    expect(server.requestsFor('pizza-palace-friends.test')).toHaveLength(0);
  });
});
