import { Types } from 'mongoose';
import { CandidateStatus, ConfidenceBand } from '../../../src/common/scraper.enums';
import { RetentionService } from '../../../src/scraper/retention/retention.service';
import { CandidatesService } from '../../../src/scraper/review/candidates.service';
import { testModels, TestModels } from '../../helpers/models';
import { connectTestMongo, disconnectTestMongo, resetTestMongo } from '../../helpers/mongo';

const NOW = new Date('2026-12-29T03:00:00Z');
const PAGE = 'https://pizza-palace.test/offers';

describe('opening a candidate in the review queue', () => {
  let models: TestModels;
  let service: CandidatesService;
  let retention: RetentionService;

  beforeAll(async () => {
    await connectTestMongo();
    models = testModels();
    const unused = {} as never;
    service = new CandidatesService(
      models.candidates as never,
      models.sites as never,
      models.offers as never,
      models.businesses as never,
      models.configs as never,
      unused,
      unused,
      unused,
      { list: async () => [] } as never,
    );
    retention = new RetentionService(
      models.candidates as never,
      models.offers as never,
      models.jobs as never,
      models.fingerprints as never,
      models.adapters as never,
      models.revisions as never,
      models.invitations as never,
    );
  });
  beforeEach(resetTestMongo);
  afterAll(disconnectTestMongo);

  const candidate = (fields: Record<string, unknown>) =>
    models.candidates.create({
      runRef: new Types.ObjectId(),
      scrapedWebsiteRef: new Types.ObjectId(),
      domain: 'pizza-palace.test',
      title: 'Two for Tuesday',
      offerType: 'buy_one_get_one_free',
      sources: [{ url: PAGE, pageTitle: 'Offers', excerpt: 'Two for Tuesday on all large pizzas', checkedAt: NOW }],
      evidence: { title: { sourceUrl: PAGE, text: 'Two for Tuesday', method: 'html:heading' } },
      extractionMethod: 'static',
      adapterId: 'generic-html',
      adapterVersion: '1.0.0',
      confidenceScore: 72,
      confidenceBand: ConfidenceBand.REVIEW_RECOMMENDED,
      contentFingerprint: 'two-for-tuesday',
      lastCheckedAt: NOW,
      ...fields,
    });

  /** The candidate as the admin page receives it. */
  const opened = async (id: Types.ObjectId) => JSON.parse(JSON.stringify(await service.detail(String(id)))).candidate;

  it('sends the evidence of each field', async () => {
    const { _id } = await candidate({});
    expect((await opened(_id)).evidence).toEqual({ title: { sourceUrl: PAGE, text: 'Two for Tuesday', method: 'html:heading' } });
  });

  // The page looks evidence up field by field: left out of the response, it crashed the whole page
  it('sends empty evidence, not none, once the page text has been deleted', async () => {
    const { _id } = await candidate({ status: CandidateStatus.REJECTED, excerptsRedactAfter: new Date(NOW.getTime() - 1000) });
    expect((await retention.run(NOW)).candidatesRedacted).toBe(1);

    const sent = await opened(_id);
    expect(sent).toMatchObject({ title: 'Two for Tuesday', evidence: {}, excerptsRedactedAt: NOW.toISOString() });
    expect(sent.sources).toEqual([expect.objectContaining({ url: PAGE, excerpt: '' })]);
  });
});
