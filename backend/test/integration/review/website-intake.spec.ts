import { Types } from 'mongoose';
import { AuthorisationSource } from '../../../src/common/scraper.enums';
import { WebsitesService } from '../../../src/scraper/review/websites.service';
import { testModels, TestModels } from '../../helpers/models';
import { connectTestMongo, disconnectTestMongo, resetTestMongo } from '../../helpers/mongo';

describe('submitting a website', () => {
  let models: TestModels;
  let service: WebsitesService;
  const started: string[] = [];

  beforeAll(async () => {
    await connectTestMongo();
    models = testModels();
    const stub = (methods: Record<string, unknown>) => methods as never;
    service = new WebsitesService(
      models.sites as never,
      models.policies as never,
      models.configs as never,
      models.jobs as never,
      models.candidates as never,
      stub({ activeOptOutFor: async () => null }),
      stub({
        startRun: async (site: { seedUrl: string }) => {
          started.push(site.seedUrl);
          return { job: { runId: new Types.ObjectId() }, created: true };
        },
      }),
      stub({ get: async () => ({ extraNeverCrawlDomains: [] }) }),
      stub({}),
      models.businesses as never,
      stub({ record: async () => undefined }),
    );
  });
  beforeEach(async () => {
    started.length = 0;
    await resetTestMongo();
  });
  afterAll(disconnectTestMongo);

  it('starts from the page submitted last, even when the website is already listed', async () => {
    const submit = (url: string) => service.submit([url], { source: AuthorisationSource.ADMIN_MANUAL, submittedBy: String(new Types.ObjectId()) });
    await submit('https://branch.pizza.test/');
    await submit('https://branch.pizza.test/Deals');
    // The bare address names no page, so it doesn't undo the one given before.
    await submit('branch.pizza.test');
    expect(started).toEqual(['https://branch.pizza.test/', 'https://branch.pizza.test/Deals', 'https://branch.pizza.test/Deals']);
    expect(await models.sites.countDocuments()).toBe(1);
  });
});
