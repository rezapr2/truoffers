import { Types } from 'mongoose';
import { AuthorisationSource, BranchMatchStatus, DomainAuthorisationStatus } from '../../../src/common/scraper.enums';
import { BranchDecision, WebsitesService } from '../../../src/scraper/review/websites.service';
import { testModels, TestModels } from '../../helpers/models';
import { connectTestMongo, disconnectTestMongo, resetTestMongo } from '../../helpers/mongo';

const HOUR = 60 * 60 * 1000;

// The logo is taken while a website is checked, so one matched by a person afterwards needs another check
describe('matching a branch to a listing', () => {
  let models: TestModels;
  let service: WebsitesService;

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
      stub({}),
      stub({}),
      stub({}),
      stub({ create: (business: { name: string }) => listing(business.name) }),
      models.businesses as never,
      stub({ record: async () => undefined }),
    );
  });
  beforeEach(resetTestMongo);
  afterAll(disconnectTestMongo);

  const listing = (name: string, extra: Record<string, unknown> = {}) => models.businesses.create({ name, slug: name.toLowerCase(), postcode: 'S1 4GF', ...extra });

  /** When the website's next check is due after the decision: 'now', as scheduled before ('later'), or never. */
  async function nextCheckAfter(decision: BranchDecision, site: Record<string, unknown> = {}) {
    const { _id } = await models.sites.create({
      domain: 'curry.test',
      registrableDomain: 'curry.test',
      seedUrl: 'https://curry.test/',
      authorisationStatus: DomainAuthorisationStatus.AUTHORISED,
      authorisationSource: AuthorisationSource.ADMIN_MANUAL,
      nextCheckAt: new Date(Date.now() + 24 * HOUR),
      businesses: [{ branchPath: '/', matchStatus: BranchMatchStatus.NEW_BUSINESS_PROPOSED }],
      ...site,
    });
    await service.decideBranch(String(_id), '/', decision, String(new Types.ObjectId()));
    const { nextCheckAt } = (await models.sites.findById(_id).lean())!;
    if (!nextCheckAt) return 'never';
    return nextCheckAt.getTime() <= Date.now() ? 'now' : 'later';
  }
  const create: BranchDecision = { action: 'create', business: { name: 'Curry' } as never };

  it('checks the website again straight away for a listing without a logo', async () => {
    expect(await nextCheckAfter(create)).toBe('now');
    await resetTestMongo();
    expect(await nextCheckAfter({ action: 'attach', businessId: String((await listing('Curry'))._id) })).toBe('now');
  });

  it('keeps the schedule when there is no logo to get', async () => {
    const withLogo = await listing('Curry', { logoUrl: '/api/files/public/2026/12/a.png' });
    expect(await nextCheckAfter({ action: 'attach', businessId: String(withLogo._id) })).toBe('later');
    await resetTestMongo();
    expect(await nextCheckAfter({ action: 'reject' })).toBe('later');
  });

  it('doesn’t hurry a website that is failing, turned our browser away, or isn’t checked any more', async () => {
    expect(await nextCheckAfter(create, { failureCount: 2 })).toBe('later');
    await resetTestMongo();
    expect(await nextCheckAfter(create, { renderBlockedAt: new Date() })).toBe('later');
    await resetTestMongo();
    expect(await nextCheckAfter(create, { nextCheckAt: undefined })).toBe('never');
  });
});
