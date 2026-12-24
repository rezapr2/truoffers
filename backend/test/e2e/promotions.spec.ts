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
import { BoostPlace, BusinessMemberRole, DiscountType, OfferStatus, PromotionPlacement, PromotionStatus, RedemptionType, Role, SubscriptionStatus, VerificationLevel } from '../../src/common/enums';
import { BoostsService } from '../../src/promotions/boosts.service';
import { MVP_PLANS } from '../../src/seed/mvp-defaults';
import { Boost } from '../../src/schemas/boost.schema';
import { Business } from '../../src/schemas/business.schema';
import { Category } from '../../src/schemas/category.schema';
import { Notification } from '../../src/schemas/notification.schema';
import { Offer } from '../../src/schemas/offer.schema';
import { Plan } from '../../src/schemas/plan.schema';
import { Promotion, PromotionProduct } from '../../src/schemas/promotion.schema';
import { Subscription } from '../../src/schemas/subscription.schema';
import { User } from '../../src/schemas/user.schema';

/**
 * Promotions show where owners are told they do, and "Flash deals": paid ones first, then offers in their last
 * 24 hours, only from takeaways that reach the visitor. A countdown customers can see is never moved later.
 * Boosts: a super admin puts a takeaway or its offer first in the places they choose, after anything paid for.
 */
describe('promotions and flash deals', () => {
  const LEEDS = 'lat=53.8188&lng=-1.5734';
  const inHours = (h: number) => new Date(Date.now() + h * 3600_000);

  let app: NestExpressApplication;
  let http: Server;
  let offers: Model<Offer>;
  let promotions: Model<Promotion>;
  let boosts: Model<Boost>;
  let businesses: Model<Business>;
  const ids = { admin: new Types.ObjectId(), staff: new Types.ObjectId(), owner: new Types.ObjectId() };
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
  const boost = (business: { _id: Types.ObjectId }, places: BoostPlace[], extra: Record<string, unknown> = {}) =>
    request(http)
      .post('/api/admin/boosts')
      .set(as('admin'))
      .send({ businessId: String(business._id), places, endsAt: inHours(24 * 7).toISOString(), ...extra });
  const get = async (path: string) => (await request(http).get(`/api${path}`).expect(200)).body;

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
    boosts = app.get(getModelToken(Boost.name));
    businesses = app.get(getModelToken(Business.name));
    const categories = await app.get<Model<Category>>(getModelToken(Category.name)).create([
      { name: 'Pizza', slug: 'pizza' },
      { name: 'Grill', slug: 'grill' },
    ]);

    await app.get<Model<Plan>>(getModelToken(Plan.name)).insertMany(MVP_PLANS.map((p) => ({ ...p, stripe: {} })));
    const jwt = app.get(JwtService, { strict: false });
    const people = [
      { key: 'admin' as const, role: Role.SUPER_ADMIN, email: 'admin@promo.test' },
      { key: 'staff' as const, role: Role.ADMIN, email: 'staff@promo.test' },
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
    [leeds, manchester] = await businesses.create([
      listing('Leeds Pizza', 'LS6 1AA', '0113 496 0111', [-1.5734, 53.8188], { town: 'Leeds', categories: [categories[0]._id], ownerId: ids.owner, members: [{ userId: ids.owner, role: BusinessMemberRole.OWNER, addedAt: new Date() }] }),
      listing('Manchester Grill', 'M14 5TQ', '0161 496 0222', [-2.2338, 53.4451], { town: 'Manchester', categories: [categories[1]._id] }),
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
    jest.restoreAllMocks();
    await promotions.deleteMany({});
    await boosts.deleteMany({});
    await offers.deleteMany({});
  });

  it('does not sell the Homepage spot until an admin puts it on sale', async () => {
    const offer = await post(leeds, 'Ongoing deal');
    const onSale = (await request(http).get('/api/promotions/products').expect(200)).body as PromotionProduct[];
    expect(onSale.map((p) => p.key)).toEqual(['top_of_search', 'category_feature', 'flash_deal']);
    const refused = await book(offer, 'homepage_spot').expect(400);
    expect(refused.body.message).toContain('not available');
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

  describe('boosts', () => {
    // Postcodes are placed from the built-in table, as when postcodes.io is down
    const offline = () => {
      const real = globalThis.fetch;
      jest.spyOn(globalThis, 'fetch').mockImplementation((input, init) => (String(input).includes('postcodes.io') ? Promise.reject(new Error('down')) : real(input, init)));
    };

    it('are for super admins only', async () => {
      const offer = await post(leeds, 'Kick-start');
      const body = { businessId: String(leeds._id), offerId: String(offer._id), places: ['homepage'], endsAt: inHours(48).toISOString() };
      await request(http).post('/api/admin/boosts').send(body).expect(401);
      for (const who of ['owner', 'staff'] as const) await request(http).post('/api/admin/boosts').set(as(who)).send(body).expect(403);
      // The rest of the team can see what's promoted
      await request(http).get('/api/admin/boosts').set(as('staff')).expect(200);
      await request(http).get('/api/admin/boosts').set(as('owner')).expect(403);
      expect(await boosts.countDocuments()).toBe(0);
    });

    it('show in every place chosen and nowhere else, and go when the boost ends or is stopped', async () => {
      offline();
      await post(leeds, 'Older');
      const kick = await post(leeds, 'Kick-start', { endsAt: inHours(24 * 5) });
      await businesses.updateOne({ _id: leeds._id }, { $set: { verificationLevel: 0 } });
      await post(leeds, 'Newest', { featured: true });
      const seen = async () => ({
        homepage: titles(await get('/promotions/placements/homepage')),
        offers: titles((await get(`/search/offers?${LEEDS}&sort=newest`)).offers)[0],
        everywhere: titles(await get('/offers?limit=60'))[0],
        cuisine: titles((await get(`/search/offers?${LEEDS}&category=pizza`)).offers)[0],
        cuisineEverywhere: titles(await get('/offers?category=pizza'))[0],
        flash: titles((await get(`/search/offers?${LEEDS}`)).flashDeals),
        flashEverywhere: titles(await get('/promotions/placements/flash')),
        takeaways: (await get('/businesses')).items[0].name,
      });
      const nowhere = { homepage: [], offers: 'Newest', everywhere: 'Newest', cuisine: 'Newest', cuisineEverywhere: 'Newest', flash: [], flashEverywhere: [], takeaways: 'Manchester Grill' };
      expect(await seen()).toEqual(nowhere);

      const only: [BoostPlace, Partial<typeof nowhere> | { homepage: string[] }][] = [
        [BoostPlace.HOMEPAGE, { homepage: ['Kick-start'] }],
        // Boosting the offers page leads a cuisine's results there too
        [BoostPlace.OFFERS, { offers: 'Kick-start', everywhere: 'Kick-start', cuisine: 'Kick-start', cuisineEverywhere: 'Kick-start' }],
        [BoostPlace.CUISINE, { cuisine: 'Kick-start', cuisineEverywhere: 'Kick-start' }],
        [BoostPlace.FLASH, { flash: ['Kick-start'], flashEverywhere: ['Kick-start'] } as never],
        [BoostPlace.TAKEAWAYS, { takeaways: 'Leeds Pizza' }],
      ];
      for (const [place, change] of only) {
        const { _id } = (await boost(leeds, [place], { offerId: String(kick._id) }).expect(201)).body;
        expect([place, await seen()]).toEqual([place, { ...nowhere, ...change }]);
        await request(http).post(`/api/admin/boosts/${_id}/stop`).set(as('admin')).expect(201);
      }
      expect(await seen()).toEqual(nowhere);

      const all = (await boost(leeds, Object.values(BoostPlace), { offerId: String(kick._id) }).expect(201)).body;
      expect(await seen()).toEqual(only.reduce((sum, [, change]) => ({ ...sum, ...change }), nowhere));
      expect((await get(`/search/offers?${LEEDS}`)).offers[0]).toMatchObject({ title: 'Kick-start', promoted: true });
      expect((await get('/businesses')).items[0]).toMatchObject({ name: 'Leeds Pizza', promoted: true });
      await boosts.updateOne({ _id: all._id }, { $set: { endsAt: inHours(-0.01) } });
      expect(await seen()).toEqual(nowhere);
      await businesses.updateOne({ _id: leeds._id }, { $set: { verificationLevel: VerificationLevel.VERIFIED } });
    });

    it('show on the homepage to people the takeaway reaches, or to everyone when the admin says so', async () => {
      offline();
      const near = await post(leeds, 'For Leeds');
      const wide = await post(manchester, 'For everyone');
      await boost(leeds, [BoostPlace.HOMEPAGE], { offerId: String(near._id) }).expect(201);
      const everyone = (await boost(manchester, [BoostPlace.HOMEPAGE], { offerId: String(wide._id), everyone: true }).expect(201)).body;
      expect(titles(await get('/promotions/placements/homepage'))).toEqual(['For Leeds', 'For everyone']);
      const fromLeeds = await get('/promotions/placements/homepage?near=LS6');
      expect(titles(fromLeeds)).toEqual(['For Leeds', 'For everyone']);
      expect(fromLeeds.map((o: { businessId: { distanceMiles: number | null } }) => o.businessId.distanceMiles)).toEqual([0, null]);
      expect(titles(await get('/promotions/placements/homepage?near=M14'))).toEqual(['For everyone']);
      // Taken back to people nearby
      await request(http).put(`/api/admin/boosts/${everyone._id}`).set(as('admin')).send({ offerId: String(wide._id), places: ['homepage'], everyone: false, endsAt: everyone.endsAt }).expect(200);
      expect(titles(await get('/promotions/placements/homepage?near=LS6'))).toEqual(['For Leeds']);
      // Nothing kept for admins gets out
      expect(fromLeeds[0]).not.toHaveProperty('origin');
      expect(fromLeeds[0].businessId).not.toHaveProperty('ownerId');
    });

    it('can be kept to some postcode areas, and never push a paid slot down', async () => {
      const paid = await post(leeds, 'Paid for');
      const boosted = await post(leeds, 'Boosted');
      await book(paid, 'top_of_search', { area: 'LS6' }).expect(201);
      const { _id } = (await boost(leeds, [BoostPlace.OFFERS], { offerId: String(boosted._id), areas: [' ls6', 'LS1', 'LS6'] }).expect(201)).body;
      expect((await boosts.findById(_id).lean())!.areas).toEqual(['LS6', 'LS1']);
      expect(titles((await get(`/search/offers?${LEEDS}&postcode=LS6`)).offers)).toEqual(['Paid for', 'Boosted']);
      const elsewhere = (await get(`/search/offers?${LEEDS}&postcode=LS7`)).offers as { promoted: boolean }[];
      expect(elsewhere.map((o) => o.promoted)).toEqual([false, false]);
      expect((await get('/offers')).some((o: { promoted?: boolean }) => o.promoted)).toBe(false);
      // It doesn't use up a slot, or the owner's own allowance
      const free = (await request(http).get(`/api/promotions/availability?productKey=top_of_search&area=LS6&unit=week&quantity=1&startsAt=${new Date().toISOString().slice(0, 10)}`).set(as('owner')).expect(200)).body;
      expect(free).toMatchObject({ used: 1, available: true });
      expect((await boost(leeds, [BoostPlace.OFFERS], { offerId: String(paid._id), areas: ['Leeds'] }).expect(400)).body.message).toContain('postcode area');
    });

    it('show in the order an admin puts them in, place by place', async () => {
      const [a, b, c] = await Promise.all(['A', 'B', 'C'].map((t) => post(leeds, t)));
      const made: string[] = [];
      for (const offer of [a, b, c]) made.push((await boost(leeds, [BoostPlace.OFFERS, BoostPlace.HOMEPAGE], { offerId: String(offer._id) }).expect(201)).body._id);
      const order = (place: string, list: string[]) => request(http).put(`/api/admin/boosts/order/${place}`).set(as('admin')).send({ ids: list });
      await order('offers', [made[2], made[0], made[1]]).expect(200);
      expect(titles((await get(`/search/offers?${LEEDS}`)).offers)).toEqual(['C', 'A', 'B']);
      expect(titles(await get('/promotions/placements/homepage'))).toEqual(['A', 'B', 'C']);
      const list = (await request(http).get('/api/admin/boosts').set(as('admin')).expect(200)).body;
      expect(list.lineup).toMatchObject({ offers: [made[2], made[0], made[1]], homepage: made, flash: [] });
      await order('nowhere', made).expect(400);
    });

    it('page through the takeaways with nothing missed or shown twice', async () => {
      const extra = await businesses.create(
        Array.from({ length: 7 }, (_, i) => {
          const at = { name: `Extra ${i}`, postcode: 'LS6 1AA', phone: `0113 496 03${10 + i}` };
          return { ...at, slug: `extra-${i}`, town: 'Leeds', location: { type: 'Point', coordinates: [-1.57 + i / 1000, 53.8188] }, ...deriveBusinessIdentity(at) };
        }),
      );
      offline();
      for (const b of [extra[6], extra[2], extra[4], extra[0]]) await boost(b, [BoostPlace.TAKEAWAYS]).expect(201);
      for (const query of ['', '&from=LS6&sort=nearest', '&sort=rating']) {
        const pages = await Promise.all([1, 2, 3].map((page) => get(`/businesses?limit=3&page=${page}${query}`)));
        const names = pages.flatMap((p) => p.items.map((b: { name: string }) => b.name)) as string[];
        expect(names.slice(0, 4)).toEqual(['Extra 6', 'Extra 2', 'Extra 4', 'Extra 0']);
        expect(new Set(names).size).toBe(9);
        expect(pages[0]).toMatchObject({ total: 9, pages: 3 });
      }
      // A name search and the Following page's suggestions are left alone, and filters still apply
      expect((await get('/businesses?q=extra')).items.some((b: { promoted?: boolean }) => b.promoted)).toBe(false);
      expect((await get('/businesses?sort=popular')).items.some((b: { promoted?: boolean }) => b.promoted)).toBe(false);
      expect((await get('/businesses?category=grill')).items.map((b: { name: string }) => b.name)).toEqual(['Manchester Grill']);
      await businesses.deleteMany({ _id: { $in: extra.map((b) => b._id) } });
    });

    it('refuse what would never show, and say why', async () => {
      const ongoing = await post(leeds, 'Ongoing');
      const later = await post(leeds, 'Ends in a month', { endsAt: inHours(24 * 30) });
      const draft = await post(leeds, 'Draft', { status: OfferStatus.DRAFT });
      const theirs = await post(manchester, 'Not theirs');
      const refused = async (places: BoostPlace[], extra: Record<string, unknown>, status = 400) => (await boost(leeds, places, extra).expect(status)).body.message as string;
      expect(await refused([BoostPlace.FLASH], { offerId: String(ongoing._id) })).toContain('no end date');
      expect(await refused([BoostPlace.FLASH], { offerId: String(later._id) })).toContain('last 7 days');
      expect(await refused([BoostPlace.OFFERS], { offerId: String(draft._id) })).toContain('live or scheduled');
      expect(await refused([BoostPlace.OFFERS], { offerId: String(theirs._id) })).toContain('this takeaway’s offers');
      expect(await refused([BoostPlace.OFFERS], {})).toContain('this takeaway’s offers');
      expect(await refused([BoostPlace.CUISINE], { offerId: String(ongoing._id), categoryIds: [String(new Types.ObjectId())] })).toContain('own cuisines');
      expect(await refused([BoostPlace.OFFERS], { offerId: String(ongoing._id), endsAt: inHours(-1).toISOString() })).toContain('later than the start');
      await boost(leeds, []).expect(400);
      await boost(leeds, ['everywhere' as BoostPlace]).expect(400);

      // One boost per offer and place at a time; the takeaways page needs no offer
      await boost(leeds, [BoostPlace.OFFERS, BoostPlace.TAKEAWAYS], { offerId: String(ongoing._id) }).expect(201);
      expect(await refused([BoostPlace.OFFERS], { offerId: String(ongoing._id) }, 409)).toContain('already a boost');
      expect(await refused([BoostPlace.TAKEAWAYS], {}, 409)).toContain('already a boost');
      await boost(leeds, [BoostPlace.HOMEPAGE], { offerId: String(ongoing._id) }).expect(201);
      await boost(leeds, [BoostPlace.TAKEAWAYS], { startsAt: inHours(24 * 8).toISOString(), endsAt: inHours(24 * 9).toISOString() }).expect(201);
      expect(await boosts.countDocuments()).toBe(3);
    });

    it('tell an admin when something stops one showing, and can be changed while they run', async () => {
      const offer = await post(leeds, 'Kick-start', { endsAt: inHours(24 * 5) });
      const made = (await boost(leeds, [BoostPlace.OFFERS, BoostPlace.FLASH], { offerId: String(offer._id), note: 'New client' }).expect(201)).body;
      const row = async () => (await request(http).get('/api/admin/boosts').set(as('admin')).expect(200)).body.boosts[0];
      expect(await row()).toMatchObject({ status: 'live', hidden: {}, note: 'New client', businessId: { name: 'Leeds Pizza' }, offerId: { title: 'Kick-start' } });
      await offers.updateOne({ _id: offer._id }, { $unset: { endsAt: 1 } });
      expect((await row()).hidden).toEqual({ flash: 'the offer has no end date now' });
      expect((await get(`/search/offers?${LEEDS}`)).flashDeals).toEqual([]);
      await offers.updateOne({ _id: offer._id }, { $set: { status: OfferStatus.PAUSED } });
      expect((await row()).hidden).toEqual({ offers: 'the offer isn’t live', flash: 'the offer isn’t live' });

      // Another offer, other places, two more weeks; it keeps its start
      const other = await post(leeds, 'Better one');
      const endsAt = inHours(24 * 21).toISOString();
      const changed = (await request(http).put(`/api/admin/boosts/${made._id}`).set(as('admin')).send({ offerId: String(other._id), places: ['homepage'], startsAt: inHours(50).toISOString(), endsAt }).expect(200)).body;
      expect(changed).toMatchObject({ places: ['homepage'], startsAt: made.startsAt, endsAt });
      expect(titles(await get('/promotions/placements/homepage'))).toEqual(['Better one']);

      await request(http).post(`/api/admin/boosts/${made._id}/stop`).set(as('admin')).expect(201);
      expect((await request(http).put(`/api/admin/boosts/${made._id}`).set(as('admin')).send({ offerId: String(other._id), places: ['homepage'], endsAt }).expect(400)).body.message).toContain('is over');
      const past = (await request(http).get('/api/admin/boosts?past=true').set(as('admin')).expect(200)).body.boosts;
      expect(past).toMatchObject([{ status: 'stopped', offerId: { title: 'Better one' } }]);
    });

    it('start on their day, and tell the owner once when they start and once when they end', async () => {
      const notifications = app.get<Model<Notification>>(getModelToken(Notification.name), { strict: false });
      const told = async () => (await notifications.find({ userId: ids.owner, type: { $in: ['promotion_live', 'promotion_ended'] } }).sort({ createdAt: 1 }).lean()).map((n) => n.title);
      await notifications.deleteMany({});
      const offer = await post(leeds, 'Kick-start');
      const service = app.get(BoostsService);
      const { _id } = (await boost(leeds, [BoostPlace.HOMEPAGE, BoostPlace.OFFERS], { offerId: String(offer._id), startsAt: inHours(24).toISOString() }).expect(201)).body;
      await service.announceDue();
      expect(await told()).toEqual([]);
      expect(await get('/promotions/placements/homepage')).toEqual([]);

      await boosts.updateOne({ _id }, { $set: { startsAt: inHours(-1) } });
      await Promise.all([service.announceDue(), service.announceDue()]);
      expect(await told()).toEqual(['We’re promoting you']);
      expect(titles(await get('/promotions/placements/homepage'))).toEqual(['Kick-start']);
      // The owner sees it on their Promote page, without the admin's note
      const mine = (await request(http).get(`/api/businesses/${leeds._id}/promotions`).set(as('owner')).expect(200)).body.boosts;
      expect(mine).toHaveLength(1);
      expect(Object.keys(mine[0]).sort()).toEqual(['_id', 'endsAt', 'offerId', 'places', 'startsAt']);

      await boosts.updateOne({ _id }, { $set: { endsAt: inHours(-0.01) } });
      await service.announceDue();
      await service.announceDue();
      expect(await told()).toEqual(['We’re promoting you', 'Your promotion has ended']);

      // Or not at all
      await boost(leeds, [BoostPlace.TAKEAWAYS], { tellOwner: false }).expect(201);
      await service.announceDue();
      expect(await told()).toHaveLength(2);
    });
  });
});
