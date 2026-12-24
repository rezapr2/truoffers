import { JwtService } from '@nestjs/jwt';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import { Connection, Model, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { deriveBusinessIdentity } from '../../src/common/business-identity';
import { BusinessMemberRole, DiscountType, OfferStatus, PromotionPlacement, PromotionStatus, RedemptionType, Role, SubscriptionStatus, VerificationLevel } from '../../src/common/enums';
import { MVP_PLANS } from '../../src/seed/mvp-defaults';
import { Business } from '../../src/schemas/business.schema';
import { Offer } from '../../src/schemas/offer.schema';
import { Plan } from '../../src/schemas/plan.schema';
import { Promotion, PromotionProduct } from '../../src/schemas/promotion.schema';
import { Subscription } from '../../src/schemas/subscription.schema';
import { User } from '../../src/schemas/user.schema';

/**
 * Promotions show where owners are told they do, and "Flash deals": paid ones first, then offers in their last
 * 24 hours, only from takeaways that reach the visitor. A countdown customers can see is never moved later.
 */
describe('promotions and flash deals', () => {
  const LEEDS = 'lat=53.8188&lng=-1.5734';
  const inHours = (h: number) => new Date(Date.now() + h * 3600_000);

  let app: NestExpressApplication;
  let http: Server;
  let offers: Model<Offer>;
  let promotions: Model<Promotion>;
  const ids = { admin: new Types.ObjectId(), owner: new Types.ObjectId() };
  const tokens = {} as Record<keyof typeof ids, string>;
  const as = (who: keyof typeof ids) => ({ Authorization: `Bearer ${tokens[who]}` });
  let leeds: { _id: Types.ObjectId };
  let manchester: { _id: Types.ObjectId };

  const post = (business: { _id: Types.ObjectId }, title: string, extra: Partial<Offer> = {}) =>
    offers.create({
      businessId: business._id,
      title,
      discountType: DiscountType.PERCENT,
      value: 20,
      displayLabel: '20% off',
      redemptionType: RedemptionType.PHONE,
      status: OfferStatus.ACTIVE,
      publishedAt: new Date(),
      contentFingerprint: title,
      ...extra,
    });
  const book = (offer: { _id: Types.ObjectId }, productKey: string, extra: Record<string, unknown> = {}) =>
    request(http)
      .post(`/api/businesses/${leeds._id}/promotions`)
      .set(as('owner'))
      .send({ offerId: String(offer._id), productKey, startsAt: new Date().toISOString().slice(0, 10), unit: productKey === 'flash_deal' ? 'deal' : 'week', quantity: 1, ...extra });
  const titles = (list: { title: string }[]) => list.map((o) => o.title);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true, logger: ['error'] }));
    const connection = app.get<Connection>(getConnectionToken());
    await connection.dropDatabase();
    await Promise.all(Object.values(connection.models).map((m) => m.syncIndexes()));
    await app.listen(0, '127.0.0.1');
    http = app.getHttpServer();
    offers = app.get(getModelToken(Offer.name));
    promotions = app.get(getModelToken(Promotion.name));

    await app.get<Model<Plan>>(getModelToken(Plan.name)).insertMany(MVP_PLANS.map((p) => ({ ...p, stripe: {} })));
    const jwt = app.get(JwtService, { strict: false });
    const people = [
      { key: 'admin' as const, role: Role.SUPER_ADMIN, email: 'admin@promo.test' },
      { key: 'owner' as const, role: Role.BUSINESS_OWNER, email: 'owner@promo.test' },
    ];
    await app
      .get<Model<User>>(getModelToken(User.name), { strict: false })
      .insertMany(people.map((p) => ({ _id: ids[p.key], name: p.key, email: p.email, role: p.role, emailVerifiedAt: new Date(), passwordHash: 'x' })));
    for (const p of people) tokens[p.key] = jwt.sign({ sub: String(ids[p.key]), email: p.email, role: p.role, name: p.key });

    const listing = (name: string, postcode: string, phone: string, coordinates: [number, number], extra: Record<string, unknown> = {}) => ({
      name,
      slug: name.toLowerCase().replace(/\s+/g, '-'),
      postcode,
      phone,
      verificationLevel: VerificationLevel.VERIFIED,
      location: { type: 'Point', coordinates },
      ...deriveBusinessIdentity({ name, postcode, phone }),
      ...extra,
    });
    [leeds, manchester] = await app.get<Model<Business>>(getModelToken(Business.name)).create([
      listing('Leeds Pizza', 'LS6 1AA', '0113 496 0111', [-1.5734, 53.8188], { town: 'Leeds', ownerId: ids.owner, members: [{ userId: ids.owner, role: BusinessMemberRole.OWNER, addedAt: new Date() }] }),
      listing('Manchester Grill', 'M14 5TQ', '0161 496 0222', [-2.2338, 53.4451], { town: 'Manchester' }),
    ]);
    await app.get<Model<Subscription>>(getModelToken(Subscription.name)).create({
      businessId: leeds._id,
      userId: ids.owner,
      planKey: 'professional',
      interval: 'monthly',
      price: 39,
      status: SubscriptionStatus.ACTIVE,
      currentPeriodEnd: inHours(480),
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  afterEach(async () => {
    await promotions.deleteMany({});
    await offers.deleteMany({});
  });

  it('does not sell or grant the Homepage spot, which has nowhere to show', async () => {
    const offer = await post(leeds, 'Ongoing deal');
    const onSale = (await request(http).get('/api/promotions/products').expect(200)).body as PromotionProduct[];
    expect(onSale.map((p) => p.key)).toEqual(['top_of_search', 'category_feature', 'flash_deal']);
    const refused = await book(offer, 'homepage_spot').expect(400);
    expect(refused.body.message).toContain('not available');
    const grant = { businessId: String(leeds._id), offerId: String(offer._id), productKey: 'homepage_spot', startsAt: new Date().toISOString().slice(0, 10), unit: 'week', quantity: 1 };
    expect((await request(http).post('/api/admin/promotions/grant').set(as('admin')).send(grant).expect(400)).body.message).toContain('off sale');
    expect(await promotions.countDocuments()).toBe(0);
  });

  it('puts Top of search first for a visitor who shared their position, when their district comes with it', async () => {
    const promoted = await post(leeds, 'Promoted deal');
    await post(leeds, 'Newer deal', { featured: true });
    await book(promoted, 'top_of_search', { area: 'LS6' }).expect(201);
    const first = async (query: string) => (await request(http).get(`/api/search/offers?${query}`).expect(200)).body.offers[0];
    expect(await first(LEEDS)).toMatchObject({ title: 'Newer deal' });
    expect(await first(`${LEEDS}&postcode=LS6`)).toMatchObject({ title: 'Promoted deal', promoted: true });
  });

  it('sells a flash deal only for an offer that ends by the last day of the booking', async () => {
    const ongoing = await post(leeds, 'Ongoing deal');
    const nextWeek = await post(leeds, 'Ends next week', { endsAt: inHours(24 * 7) });
    const tomorrow = await post(leeds, 'Ends tomorrow', { endsAt: inHours(30) });
    for (const offer of [ongoing, nextWeek]) expect((await book(offer, 'flash_deal').expect(400)).body).toMatchObject({ code: 'flash_needs_end' });
    await book(tomorrow, 'flash_deal').expect(201);
    // Other promotions take an offer with no end date
    await book(ongoing, 'top_of_search', { area: 'LS6' }).expect(201);
  });

  it('shows paid flash deals first, then offers about to end, from takeaways near the visitor', async () => {
    const paid = await post(leeds, 'Paid flash deal', { endsAt: inHours(30) });
    await post(leeds, 'Ends in five hours', { endsAt: inHours(5) });
    await post(leeds, 'Ends in two hours', { endsAt: inHours(2) });
    await post(leeds, 'Ends in two days', { endsAt: inHours(48) });
    await post(leeds, 'Ongoing deal');
    await post(manchester, 'Manchester ends in an hour', { endsAt: inHours(1) });
    await book(paid, 'flash_deal').expect(201);

    const near = (await request(http).get(`/api/search/offers?${LEEDS}`).expect(200)).body;
    expect(titles(near.flashDeals)).toEqual(['Paid flash deal', 'Ends in two hours', 'Ends in five hours']);
    expect(near.flashDeals.map((o: { promoted: boolean }) => o.promoted)).toEqual([true, false, false]);
    expect(near.flashDeals[0].business.name).toBe('Leeds Pizza');
    // They stay in the results too
    expect(near.count).toBe(5);

    // Nowhere in particular: the whole UK
    const all = (await request(http).get('/api/promotions/placements/flash').expect(200)).body;
    expect(titles(all)).toEqual(['Paid flash deal', 'Manchester ends in an hour', 'Ends in two hours', 'Ends in five hours']);
    expect(all[0].businessId).toMatchObject({ name: 'Leeds Pizza' });
    // Nothing kept for admins gets out
    expect(all[0]).not.toHaveProperty('origin');

    const nowhereNear = (await request(http).get('/api/search/offers?lat=50.1&lng=-5.5').expect(200)).body;
    expect(nowhereNear.flashDeals).toEqual([]);
  });

  it('ends an offer at a time of day, and never moves an end customers are counting down to', async () => {
    const edit = (offer: { _id: Types.ObjectId; title: string }, body: Record<string, unknown>) =>
      request(http)
        .patch(`/api/offers/${offer._id}`)
        .set(as('owner'))
        .send({ title: offer.title, discountType: DiscountType.PERCENT, value: 20, redemptionType: RedemptionType.PHONE, ...body });
    const today = await post(leeds, 'Ends in three hours', { endsAt: inHours(3) });
    expect((await edit(today, { endsAt: inHours(27).toISOString() }).expect(400)).body).toMatchObject({ code: 'countdown_running' });
    // Everything else can still change, and it can end sooner
    await edit(today, { title: 'Ends in three hours!', endsAt: today.endsAt!.toISOString() }).expect(200);
    const sooner = inHours(1);
    await edit(today, { endsAt: sooner.toISOString() }).expect(200);
    expect((await offers.findById(today._id).lean())!.endsAt).toEqual(sooner);
    expect((await edit(today, { endsAt: null }).expect(400)).body).toMatchObject({ code: 'countdown_running' });

    // Not counting down yet: it can be extended, unless a flash deal is booked for it
    const inTwoDays = await post(leeds, 'Ends in two days', { endsAt: inHours(40) });
    await edit(inTwoDays, { endsAt: inHours(42).toISOString() }).expect(200);
    await book(inTwoDays, 'flash_deal').expect(201);
    expect((await edit(inTwoDays, { endsAt: inHours(24 * 20).toISOString() }).expect(400)).body).toMatchObject({ code: 'flash_booked' });
    await promotions.updateMany({ productKey: PromotionPlacement.FLASH_DEAL }, { $set: { status: PromotionStatus.CANCELLED } });
    await edit(inTwoDays, { endsAt: inHours(24 * 20).toISOString(), dailyStartTime: '17:00', dailyEndTime: '21:00' }).expect(200);
    // "Ongoing" and an empty time window take off what was set before
    await edit(inTwoDays, { endsAt: null, dailyStartTime: null, dailyEndTime: null }).expect(200);
    const ongoing = (await offers.findById(inTwoDays._id).lean())!;
    for (const field of ['endsAt', 'dailyStartTime', 'dailyEndTime']) expect(ongoing).not.toHaveProperty(field);

    // A draft customers never saw is free to change
    const draft = await post(leeds, 'Draft ends today', { endsAt: inHours(3), status: OfferStatus.DRAFT, publishedAt: undefined });
    await edit(draft, { endsAt: inHours(100).toISOString() }).expect(200);
  });
});
