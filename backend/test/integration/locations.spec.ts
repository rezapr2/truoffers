import { BusinessesService } from '../../src/businesses/businesses.service';
import { geocodePostcode } from '../../src/common/postcode.util';
import { LocationsService } from '../../src/locations/locations.service';
import { testModels } from '../helpers/models';
import { connectTestMongo, disconnectTestMongo, resetTestMongo } from '../helpers/mongo';

const point = (...coordinates: number[]) => ({ type: 'Point', coordinates });
const LS6 = { longitude: -1.578508, latitude: 53.820352 };
const DAY = 24 * 3600_000;

describe('takeaway locations', () => {
  const realFetch = global.fetch;
  let businesses: any;
  let service: LocationsService;
  let requests: { url: string; body?: { postcodes: string[] } }[];
  // What postcodes.io knows; null: it is down
  let known: Record<string, typeof LS6> | null;

  const listing = (fields: Record<string, unknown> = {}) =>
    businesses.create({ name: 'Bella Napoli', slug: `bella-${Math.random()}`, postcode: 'LS6 3HN', status: 'active', ...fields });
  const stored = (b: { _id: unknown }) => businesses.findById(b._id).lean();

  beforeAll(async () => {
    await connectTestMongo();
    businesses = testModels().businesses;
    service = new LocationsService(businesses);
  });
  beforeEach(async () => {
    await resetTestMongo();
    requests = [];
    known = { 'LS6 3HN': LS6 };
    global.fetch = (async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      requests.push({ url, body });
      if (!known) throw new Error('down');
      if (body) return Response.json({ result: body.postcodes.map((query: string) => ({ query, result: known![query] ?? null })) });
      if (url.includes('/outcodes/')) return Response.json({ result: { longitude: -1.5, latitude: 53.8 } });
      const result = known[decodeURIComponent(url.split('/').pop()!)];
      return Response.json({ result }, { status: result ? 200 : 404 });
    }) as typeof fetch;
  });
  afterAll(async () => {
    global.fetch = realFetch;
    await disconnectTestMongo();
  });

  it('tells a postcode from the middle of its district', async () => {
    expect(await geocodePostcode('LS6 3HN')).toMatchObject({ lat: 53.820352, accuracy: 'postcode' });
    expect(await geocodePostcode('LS6 9ZZ')).toMatchObject({ lat: 53.8, accuracy: 'district' });
    known = null;
    expect(await geocodePostcode('LS6 3HN')).toMatchObject({ accuracy: 'district' });
    expect(await geocodePostcode('ZE1 0AA')).toBeNull();
  });

  it('are found for listings without their postcode’s own, in one request', async () => {
    const nowhere = await listing();
    const old = await listing({ name: 'Old', location: point(-1.5734, 53.8188) });
    const rough = await listing({ name: 'Rough', location: point(-1.5, 53.8), locationAccuracy: 'district' });
    const done = await listing({ name: 'Done', location: point(1, 52), locationAccuracy: 'postcode' });
    const suspended = await listing({ name: 'Suspended', status: 'suspended' });
    expect(await service.locateDue()).toEqual({ checked: 3, located: 3 });
    expect(requests).toHaveLength(1);
    for (const b of [nowhere, old, rough]) {
      expect(await stored(b)).toMatchObject({ location: point(-1.578508, 53.820352), locationAccuracy: 'postcode', updatedAt: b.updatedAt });
    }
    expect((await stored(done)).location).toEqual(point(1, 52));
    expect(await stored(suspended)).not.toHaveProperty('location');
    expect(await service.locateDue()).toEqual({ checked: 0, located: 0 });
  });

  it('are retried after a day when the postcode is unknown', async () => {
    const b = await listing({ postcode: 'LS6 9ZZ', location: point(-1.5, 53.8), locationAccuracy: 'district' });
    const now = new Date();
    expect(await service.locateDue(now)).toEqual({ checked: 1, located: 0 });
    expect(await stored(b)).toMatchObject({ location: point(-1.5, 53.8), locationAccuracy: 'district' });
    expect(await service.locateDue(new Date(now.getTime() + DAY - 1000))).toEqual({ checked: 0, located: 0 });
    expect(await service.locateDue(new Date(now.getTime() + DAY + 1000))).toEqual({ checked: 1, located: 0 });
  });

  it('are only the district’s when that is all there is, so nearby searches still find the takeaway', async () => {
    const b = await listing({ postcode: 'LS6 9ZZ' });
    expect(await service.locateDue()).toEqual({ checked: 1, located: 0 });
    expect(await stored(b)).toMatchObject({ location: point(-1.5, 53.8), locationAccuracy: 'district' });
  });

  it('are stored whichever way the postcode was written', async () => {
    known = { 'ls6 3hn': LS6, ' LS6 3HN': LS6 };
    // Straight into the database, as a migration would: the schema tidies postcodes otherwise
    for (const postcode of Object.keys(known)) await businesses.collection.insertOne({ name: postcode, slug: postcode, postcode, status: 'active' });
    expect(await service.locateDue()).toEqual({ checked: 2, located: 2 });
    expect(await businesses.collection.countDocuments({ locationAccuracy: 'postcode' })).toBe(2);
    expect(await service.locateDue()).toEqual({ checked: 0, located: 0 });
  });

  it('leave alone a postcode that is edited while it is being looked up', async () => {
    const b = await listing();
    const answer = global.fetch;
    global.fetch = (async (...args: Parameters<typeof fetch>) => {
      await businesses.updateOne({ _id: b._id }, { $set: { postcode: 'S1 4PP' } });
      return answer(...args);
    }) as typeof fetch;
    expect(await service.locateDue()).toEqual({ checked: 1, located: 0 });
    for (const field of ['location', 'locationAccuracy', 'locationCheckedAt']) expect(await stored(b)).not.toHaveProperty(field);
  });

  it('are retried on the next run when postcodes.io is down', async () => {
    await listing();
    known = null;
    await expect(service.locateDue()).rejects.toThrow('down');
    known = { 'LS6 3HN': LS6 };
    expect(await service.locateDue()).toEqual({ checked: 1, located: 1 });
  });

  describe('when a listing is edited', () => {
    const edit = async (b: { _id: unknown }, fields: Record<string, unknown>) => {
      const business = await businesses.findById(b._id);
      await BusinessesService.prototype.applyFields.call({}, business, fields);
      await business.save();
      return stored(b);
    };
    const located = { location: point(1, 52), locationAccuracy: 'postcode', locationCheckedAt: new Date() };

    it('move with the postcode', async () => {
      const after = await edit(await listing({ postcode: 'S1 4PP', ...located }), { postcode: 'LS6 3HN' });
      expect(after).toMatchObject({ postcodeArea: 'LS6', location: point(-1.578508, 53.820352), locationAccuracy: 'postcode' });
    });

    it('are cleared, to be found later, when the new postcode can’t be', async () => {
      known = null;
      const after = await edit(await listing(located), { postcode: 'ZE1 0AA' });
      for (const field of ['location', 'locationAccuracy', 'locationCheckedAt']) expect(after).not.toHaveProperty(field);
    });

    it('stay when the postcode is saved unchanged', async () => {
      known = null;
      expect(await edit(await listing(located), { name: 'Bella', postcode: 'LS6 3HN' })).toMatchObject(located);
      expect(requests).toHaveLength(0);
    });
  });
});
