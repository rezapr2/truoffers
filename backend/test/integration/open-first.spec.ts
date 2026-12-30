import mongoose from 'mongoose';
import { BusinessesService } from '../../src/businesses/businesses.service';
import { VerificationLevel } from '../../src/common/enums';
import { DAYS } from '../../src/opening-hours/opening-hours';
import { Category, CategorySchema } from '../../src/schemas/category.schema';
import { Area, AreaSchema } from '../../src/schemas/taxonomy.schema';
import { SearchParams, SearchService } from '../../src/search/search.service';
import { testModels } from '../helpers/models';
import { connectTestMongo, disconnectTestMongo, resetTestMongo } from '../helpers/mongo';

// Leeds, as the offline list of districts has LS6
const LS6: [number, number] = [-1.5734, 53.8188];
const milesNorth = (miles: number) => ({ type: 'Point', coordinates: [LS6[0], LS6[1] + miles / 69.17] });
const everyDay = (hours: string) => Object.fromEntries(DAYS.map((d) => [d, hours]));
const OPEN = { openingHours: everyDay('Open 24 hours') };
const SHUT = { openingHours: everyDay('Closed') };

describe('a postcode search lists takeaways that are open first', () => {
  let businesses: any;
  let offers: any;
  let search: SearchService;
  let directory: BusinessesService;
  let promoted: string[] = [];

  /** A takeaway this many miles from the visitor, with one offer named after it. */
  const shop = async (name: string, miles: number, fields: Record<string, unknown> = {}, offer: Record<string, unknown> = {}) => {
    const { _id } = await businesses.create({ name, slug: name.toLowerCase().replace(/\s+/g, '-'), postcode: 'LS6 1AA', status: 'active', location: milesNorth(miles), ...fields });
    return offers.create({ businessId: _id, title: name, displayLabel: '20% off', discountType: 'percent', value: 20, redemptionType: 'show_in_store', status: 'active', ...offer });
  };
  const near = (params: SearchParams = {}) => search.searchOffers({ lng: LS6[0], lat: LS6[1], postcode: 'LS6', ...params });
  const offered = async (params?: SearchParams) => (await near(params)).offers.map((o) => o.title);
  const listed = async (params: Parameters<BusinessesService['list']>[0] = {}) => (await directory.list({ near: 'LS6', ...params })).items.map((b) => b.name);

  beforeAll(async () => {
    await connectTestMongo();
    ({ businesses, offers } = testModels() as any);
    await businesses.syncIndexes();
    const categories = mongoose.models[Category.name] ?? mongoose.model(Category.name, CategorySchema as any);
    const areas = mongoose.models[Area.name] ?? mongoose.model(Area.name, AreaSchema as any);
    const boosts = { live: async () => [] };
    const promotions = { promotedOfferIds: async (placement: string) => (placement === 'top_of_search' ? promoted : []) };
    search = new (SearchService as any)(businesses, offers, categories, areas, { plansFor: async () => new Map() }, promotions, boosts);
    const deps: unknown[] = [businesses, undefined, undefined, offers, categories];
    deps[8] = areas;
    deps[BusinessesService.length - 1] = boosts;
    directory = new (BusinessesService as any)(...deps);
  });
  beforeEach(async () => {
    await resetTestMongo();
    promoted = [];
    // An ordinary Wednesday: on a bank holiday the usual hours don't count. The postcode is looked up offline
    jest.useFakeTimers({ now: new Date('2026-12-30T19:00:00Z'), doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });
  afterAll(disconnectTestMongo);

  it('and the nearest first among those, then the rest, nearest first', async () => {
    await shop('Shut near', 0.2, SHUT);
    await shop('No hours', 0.5);
    await shop('Open far', 3, OPEN);
    await shop('Open near', 1, OPEN);
    await shop('Opens later', 0.8, { openingHours: everyDay('20:00–23:00') });
    const order = ['Open near', 'Open far', 'Shut near', 'No hours', 'Opens later'];
    expect(await offered()).toEqual(order);
    expect((await near()).businesses.map((b) => b.name)).toEqual(order);
    expect(await listed()).toEqual(order);
    // An hour later
    jest.setSystemTime(new Date('2026-12-30T20:00:00Z'));
    expect((await offered()).slice(0, 2)).toEqual(['Opens later', 'Open near']);
    expect((await listed()).slice(0, 2)).toEqual(['Opens later', 'Open near']);
  });

  it('whether or not they are on Foodbell: it moves nobody up', async () => {
    await shop('Near', 1, OPEN);
    await shop('Middle', 2, OPEN);
    await shop('Far', 3, OPEN);
    const onFoodbell = async (...names: string[]) => {
      await businesses.updateMany({}, { $set: { isFoodbellClient: false }, $unset: { foodbell: 1 } });
      await businesses.updateMany({ name: { $in: names } }, { $set: { isFoodbellClient: true, foodbell: { storeId: 's1', status: 'connected', connectedAt: new Date() } } });
    };
    for (const partners of [[], ['Far'], ['Middle', 'Far'], ['Near']]) {
      await onFoodbell(...partners);
      expect(await offered()).toEqual(['Near', 'Middle', 'Far']);
      expect((await near()).businesses.map((b) => b.name)).toEqual(['Near', 'Middle', 'Far']);
      expect(await listed()).toEqual(['Near', 'Middle', 'Far']);
    }
  });

  it('keeps an open one that would have been past the end of the list', async () => {
    for (let i = 1; i <= 5; i++) await shop(`Shut ${i}`, i / 10, SHUT);
    await shop('Open', 3, OPEN);
    expect(await offered({ limit: 2 })).toEqual(['Open', 'Shut 1']);
  });

  it('after paid offers, and before Featured and verified ones that are closed', async () => {
    await shop('Shut featured', 0.1, { ...SHUT, featured: true }, { featured: true });
    await shop('Shut verified', 0.2, { ...SHUT, verificationLevel: VerificationLevel.VERIFIED });
    await shop('Open', 2, OPEN);
    await shop('Open verified', 3, { ...OPEN, verificationLevel: VerificationLevel.VERIFIED });
    const paid = await shop('Shut paid', 1, SHUT);
    expect(await listed()).toEqual(['Open verified', 'Open', 'Shut featured', 'Shut verified', 'Shut paid']);
    promoted = [String(paid._id)];
    expect(await offered()).toEqual(['Shut paid', 'Open verified', 'Open', 'Shut featured', 'Shut verified']);
  });

  it('unless the visitor picks a sort', async () => {
    await shop('Shut near', 0.2, SHUT);
    await shop('Open far', 3, OPEN);
    expect(await offered({ sort: 'nearest' })).toEqual(['Shut near', 'Open far']);
    expect(await listed({ sort: 'nearest' })).toEqual(['Shut near', 'Open far']);
  });

  it('through the pages of the directory, with nothing missed or shown twice', async () => {
    for (let i = 1; i <= 7; i++) await shop(`Shop ${i}`, i / 10, i % 2 ? SHUT : OPEN);
    const pages = await Promise.all([1, 2, 3].map((page) => listed({ page, limit: 3 })));
    expect(pages).toEqual([['Shop 2', 'Shop 4', 'Shop 6'], ['Shop 1', 'Shop 3', 'Shop 5'], ['Shop 7']]);
    const [first] = (await directory.list({ near: 'LS6', limit: 1 })).items;
    expect(first).toMatchObject({ name: 'Shop 2', distanceMiles: expect.any(Number) });
    expect(first).not.toHaveProperty('nameNormalized');
  });
});
