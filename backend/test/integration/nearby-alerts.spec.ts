import mongoose, { Model, Types } from 'mongoose';
import { BusinessStatus } from '../../src/common/enums';
import type { AppPushMessage, FcmService } from '../../src/platform/fcm.service';
import { NEARBY_DAILY_LIMIT, NearbyAlertsService } from '../../src/platform/nearby-alerts.service';
import { AppDevice, AppDeviceSchema } from '../../src/schemas/app-device.schema';
import { Business, BusinessSchema } from '../../src/schemas/business.schema';
import { connectTestMongo, disconnectTestMongo, resetTestMongo } from '../helpers/mongo';

function model<T>(name: string, schema: mongoose.Schema<any>): Model<T> {
  return (mongoose.models[name] ?? mongoose.model(name, schema)) as unknown as Model<T>;
}

// Leeds city centre, and points about 1, 4 and 12 miles from it
const TAKEAWAY: [number, number] = [-1.5491, 53.8008];
const ONE_MILE: [number, number] = [-1.5491, 53.8153];
const FOUR_MILES: [number, number] = [-1.5491, 53.8587];
const TWELVE_MILES: [number, number] = [-1.5491, 53.9745];
// A degree of latitude is about 69.17 miles on MongoDB's sphere
const milesNorth = (miles: number): [number, number] => [TAKEAWAY[0], TAKEAWAY[1] + miles / 69.17];
// 13:00 UK on a winter weekday: outside quiet hours
const AFTERNOON = new Date('2026-12-14T13:00:00Z');

/** Stands in for Firebase: records who would get what, and can refuse some tokens. */
class FakeFcm {
  enabled = true;
  sent: { id: string; message: AppPushMessage }[] = [];
  refuse = new Set<string>();
  async send(ids: string[], message: AppPushMessage | ((id: string) => AppPushMessage)) {
    const ok = ids.filter((t) => !this.refuse.has(t));
    for (const id of ok) this.sent.push({ id, message: typeof message === 'function' ? message(id) : message });
    return ok;
  }
}

describe('Nearby offer alerts for app users', () => {
  let devices: Model<AppDevice>;
  let businesses: Model<Business>;
  let fcm: FakeFcm;
  let service: NearbyAlertsService;
  let business: { _id: Types.ObjectId };
  const pizza = new Types.ObjectId();
  const curry = new Types.ObjectId();

  const phone = (installationId: string, coordinates: [number, number], extra: Partial<AppDevice> = {}) =>
    devices.create({ installationId, location: { type: 'Point', coordinates }, radiusMiles: 5, ...extra });
  const offer = (extra: Record<string, unknown> = {}) => ({
    _id: new Types.ObjectId(),
    title: 'Any large pizza for £10',
    displayLabel: '£10 pizza',
    businessId: business._id,
    ...extra,
  });
  const notified = () => fcm.sent.map((s) => s.id).sort();

  beforeAll(async () => {
    await connectTestMongo();
    devices = model<AppDevice>(AppDevice.name, AppDeviceSchema);
    businesses = model<Business>(Business.name, BusinessSchema);
    await Promise.all([devices.syncIndexes(), businesses.syncIndexes()]);
  });
  afterAll(disconnectTestMongo);

  beforeEach(async () => {
    await resetTestMongo();
    fcm = new FakeFcm();
    service = new NearbyAlertsService(devices as never, businesses as never, fcm as unknown as FcmService);
    business = await businesses.create({
      name: 'Bella Napoli',
      slug: 'bella-napoli-leeds',
      postcode: 'LS1 4AP',
      status: BusinessStatus.ACTIVE,
      location: { type: 'Point', coordinates: TAKEAWAY },
      categories: [pizza],
    });
  });

  it('reaches phones within their own distance, nearest wording included, and no further', async () => {
    await businesses.updateOne({ _id: business._id }, { $set: { searchRadiusMiles: 20 } });
    await phone('near-1mi-aaaaaaaaaaaaaaaaa', ONE_MILE);
    await phone('near-4mi-aaaaaaaaaaaaaaaaa', FOUR_MILES);
    await phone('far-4mi-radius-2-aaaaaaaa', FOUR_MILES, { radiusMiles: 2 });
    await phone('far-12mi-aaaaaaaaaaaaaaaaa', TWELVE_MILES, { radiusMiles: 10 });
    await phone('wide-12mi-aaaaaaaaaaaaaaaa', TWELVE_MILES, { radiusMiles: 15 });
    await devices.create({ installationId: 'no-location-aaaaaaaaaaaaaa' });

    const o = offer();
    expect(await service.announce(o, { now: AFTERNOON })).toBe(3);
    expect(notified()).toEqual(['near-1mi-aaaaaaaaaaaaaaaaa', 'near-4mi-aaaaaaaaaaaaaaaaa', 'wide-12mi-aaaaaaaaaaaaaaaa']);

    const near = fcm.sent.find((s) => s.id === 'near-1mi-aaaaaaaaaaaaaaaaa')!.message;
    expect(near).toMatchObject({
      title: '£10 pizza at Bella Napoli',
      body: 'Any large pizza for £10 · 1 mile away',
      channel: 'nearby_offers',
      tag: `offer-${String(o._id)}`,
      data: { type: 'offer', offerId: String(o._id), businessSlug: 'bella-napoli-leeds', url: expect.stringMatching(new RegExp(`^/offer/${String(o._id)}-`)) },
    });
  });

  it("goes no further than the takeaway's search radius: 4 miles, or its own", async () => {
    await phone('near-1mi-aaaaaaaaaaaaaaaaa', ONE_MILE, { radiusMiles: 15 });
    await phone('inside-3.9mi-aaaaaaaaaaaaa', milesNorth(3.9), { radiusMiles: 15 });
    await phone('outside-4.1mi-aaaaaaaaaaaa', milesNorth(4.1), { radiusMiles: 15 });
    await phone('far-12mi-aaaaaaaaaaaaaaaaa', TWELVE_MILES, { radiusMiles: 15 });

    await service.announce(offer(), { now: AFTERNOON });
    expect(notified()).toEqual(['inside-3.9mi-aaaaaaaaaaaaa', 'near-1mi-aaaaaaaaaaaaaaaaa']);

    fcm.sent = [];
    await businesses.updateOne({ _id: business._id }, { $set: { searchRadiusMiles: 2 } });
    await service.announce(offer(), { now: AFTERNOON });
    expect(notified()).toEqual(['near-1mi-aaaaaaaaaaaaaaaaa']);

    fcm.sent = [];
    await businesses.updateOne({ _id: business._id }, { $set: { searchRadiusMiles: 13 } });
    await service.announce(offer(), { now: AFTERNOON });
    expect(notified()).toEqual(['far-12mi-aaaaaaaaaaaaaaaaa', 'inside-3.9mi-aaaaaaaaaaaaa', 'near-1mi-aaaaaaaaaaaaaaaaa', 'outside-4.1mi-aaaaaaaaaaaa']);
  });

  it('respects chosen cuisines and switched-off alerts', async () => {
    await phone('likes-pizza-aaaaaaaaaaaaaa', ONE_MILE, { categoryIds: [pizza] });
    await phone('likes-curry-aaaaaaaaaaaaaa', ONE_MILE, { categoryIds: [curry] });
    await phone('likes-both-aaaaaaaaaaaaaaa', ONE_MILE, { categoryIds: [curry, pizza] });
    await phone('any-cuisine-aaaaaaaaaaaaaa', ONE_MILE);
    await phone('alerts-off-aaaaaaaaaaaaaaa', ONE_MILE, { nearbyAlerts: false });

    await service.announce(offer(), { now: AFTERNOON });
    expect(notified()).toEqual(['any-cuisine-aaaaaaaaaaaaaa', 'likes-both-aaaaaaaaaaaaaaa', 'likes-pizza-aaaaaaaaaaaaaa']);
  });

  it('only reaches phones without a cuisine filter when the takeaway has no cuisine', async () => {
    await businesses.updateOne({ _id: business._id }, { $set: { categories: [] } });
    await phone('likes-pizza-aaaaaaaaaaaaaa', ONE_MILE, { categoryIds: [pizza] });
    await phone('any-cuisine-aaaaaaaaaaaaaa', ONE_MILE);
    await service.announce(offer(), { now: AFTERNOON });
    expect(notified()).toEqual(['any-cuisine-aaaaaaaaaaaaaa']);
  });

  it('skips phones that already heard about the offer as followers', async () => {
    await phone('follower-aaaaaaaaaaaaaaaaa', ONE_MILE);
    await phone('neighbour-aaaaaaaaaaaaaaaa', ONE_MILE);
    await service.announce(offer(), { now: AFTERNOON, skipInstallationIds: new Set(['follower-aaaaaaaaaaaaaaaaa']) });
    expect(notified()).toEqual(['neighbour-aaaaaaaaaaaaaaaa']);
  });

  it(`sends at most ${NEARBY_DAILY_LIMIT} a UK day per phone, starting again the next day`, async () => {
    await phone('busy-area-aaaaaaaaaaaaaaaa', ONE_MILE);
    // Five offers announced at the same moment
    const counts = await Promise.all(Array.from({ length: 5 }, () => service.announce(offer(), { now: AFTERNOON })));
    expect(counts.reduce((a, b) => a + b, 0)).toBe(NEARBY_DAILY_LIMIT);
    expect(fcm.sent).toHaveLength(NEARBY_DAILY_LIMIT);
    expect(await devices.findOne({ installationId: 'busy-area-aaaaaaaaaaaaaaaa' }).lean()).toMatchObject({ nearbyDay: '2026-12-14', nearbyCount: NEARBY_DAILY_LIMIT });

    const tomorrow = new Date('2026-12-15T13:00:00Z');
    expect(await service.announce(offer(), { now: tomorrow })).toBe(1);
    expect(await devices.findOne({ installationId: 'busy-area-aaaaaaaaaaaaaaaa' }).lean()).toMatchObject({ nearbyDay: '2026-12-15', nearbyCount: 1 });
  });

  it('gives a phone its slot back when the send failed', async () => {
    await phone('flaky-aaaaaaaaaaaaaaaaaaaa', ONE_MILE);
    fcm.refuse.add('flaky-aaaaaaaaaaaaaaaaaaaa');
    expect(await service.announce(offer(), { now: AFTERNOON })).toBe(0);
    expect(await devices.findOne({ installationId: 'flaky-aaaaaaaaaaaaaaaaaaaa' }).lean()).toMatchObject({ nearbyCount: 0 });
  });

  it('stays quiet at night, for offers not running yet or over, for hidden takeaways, and with push off', async () => {
    await phone('sleepy-aaaaaaaaaaaaaaaaaaa', ONE_MILE);
    expect(await service.announce(offer(), { now: new Date('2026-12-14T22:30:00Z') })).toBe(0);
    expect(await service.announce(offer(), { now: new Date('2026-12-14T07:30:00Z') })).toBe(0);
    expect(await service.announce(offer({ startsAt: new Date('2026-12-20T00:00:00Z') }), { now: AFTERNOON })).toBe(0);
    expect(await service.announce(offer({ endsAt: new Date('2026-12-01T00:00:00Z') }), { now: AFTERNOON })).toBe(0);

    await businesses.updateOne({ _id: business._id }, { $set: { status: BusinessStatus.SUSPENDED } });
    expect(await service.announce(offer(), { now: AFTERNOON })).toBe(0);
    await businesses.updateOne({ _id: business._id }, { $set: { status: BusinessStatus.ACTIVE } });

    fcm.enabled = false;
    expect(await service.announce(offer(), { now: AFTERNOON })).toBe(0);
    expect(fcm.sent).toHaveLength(0);
    expect(await devices.findOne({ installationId: 'sleepy-aaaaaaaaaaaaaaaaaaa' }).lean()).toMatchObject({ nearbyCount: 0 });
  });
});
