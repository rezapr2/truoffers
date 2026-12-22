import { shownNear } from '../../src/common/search-radius';
import { testModels } from '../helpers/models';
import { connectTestMongo, disconnectTestMongo, resetTestMongo } from '../helpers/mongo';

// Leeds city centre; a degree of latitude is about 69.17 miles on MongoDB's sphere
const VISITOR: [number, number] = [-1.5491, 53.8008];
const milesNorth = (miles: number) => ({ type: 'Point', coordinates: [VISITOR[0], VISITOR[1] + miles / 69.17] });

describe('how far from a visitor a takeaway is shown', () => {
  let businesses: any;

  const listing = (name: string, miles: number, fields: Record<string, unknown> = {}) =>
    businesses.create({ name, slug: name.toLowerCase(), postcode: 'LS1 4AP', status: 'active', location: milesNorth(miles), ...fields });
  const shown = async (query: Record<string, unknown> = {}, withinMeters?: number) =>
    (await businesses.aggregate(shownNear(VISITOR, query, withinMeters))).map((b: { name: string }) => b.name);

  beforeAll(async () => {
    await connectTestMongo();
    businesses = testModels().businesses;
    await businesses.syncIndexes();
  });
  beforeEach(resetTestMongo);
  afterAll(disconnectTestMongo);

  it('is 4 miles unless the takeaway has its own distance, nearest first', async () => {
    await listing('Outside', 4.1);
    await listing('Inside', 3.9);
    await listing('Wide', 9.9, { searchRadiusMiles: 10 });
    await listing('Wide but further', 10.1, { searchRadiusMiles: 10 });
    await listing('Narrow', 1.1, { searchRadiusMiles: 1 });
    await listing('Narrow and near', 0.9, { searchRadiusMiles: 1 });
    await listing('No position', 0, { location: undefined });
    expect(await shown()).toEqual(['Narrow and near', 'Inside', 'Wide']);
  });

  it("is narrowed, never widened, by the visitor's own limit and by filters", async () => {
    await listing('Near', 1);
    await listing('Far', 3);
    await listing('Too far', 5);
    expect(await shown({}, 2 * 1609)).toEqual(['Near']);
    expect(await shown({}, 20 * 1609)).toEqual(['Near', 'Far']);
    expect(await shown({ name: 'Far' })).toEqual(['Far']);
  });

  it('refuses distances outside 0.5 to 50 miles', async () => {
    await expect(listing('Nowhere', 1, { searchRadiusMiles: 0 })).rejects.toThrow(/searchRadiusMiles/);
    await expect(listing('Everywhere', 1, { searchRadiusMiles: 51 })).rejects.toThrow(/searchRadiusMiles/);
  });
});
