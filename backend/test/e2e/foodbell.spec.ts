import { JwtService } from '@nestjs/jwt';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { Connection, Model, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { BusinessesService } from '../../src/businesses/businesses.service';
import { deriveBusinessIdentity } from '../../src/common/business-identity';
import { BusinessMemberRole, OfferStatus, Role, SubscriptionStatus, VerificationLevel } from '../../src/common/enums';
import { SYNC_UNFINISHED } from '../../src/foodbell/foodbell.error';
import { signRequest } from '../../src/foodbell/foodbell.signature';
import { MVP_PLANS } from '../../src/seed/mvp-defaults';
import { AnalyticsEvent } from '../../src/schemas/analytics-event.schema';
import { Business } from '../../src/schemas/business.schema';
import { MenuItem } from '../../src/schemas/menu.schema';
import { Offer } from '../../src/schemas/offer.schema';
import { Plan } from '../../src/schemas/plan.schema';
import { Subscription } from '../../src/schemas/subscription.schema';
import { User } from '../../src/schemas/user.schema';
import { CODE, deal, fakeFoodbell, SECRET, snapshot, STORE_ID } from '../helpers/foodbell';

describe('Foodbell integration', () => {
  let app: NestExpressApplication;
  let http: Server;
  let fake: ReturnType<typeof fakeFoodbell>;
  let offers: Model<Offer>;
  let businesses: Model<Business>;
  let menuItems: Model<MenuItem>;
  const ownerId = new Types.ObjectId();
  const staffId = new Types.ObjectId();
  let businessId: string;
  const tokens: Record<string, string> = {};
  const as = (who: 'owner' | 'staff') => ({ Authorization: `Bearer ${tokens[who]}` });

  const webhook = (event: unknown, secret = SECRET) => {
    const body = JSON.stringify(event);
    return request(http)
      .post('/api/integrations/foodbell/webhook')
      .set('Content-Type', 'application/json')
      .set('x-truoffers-signature', signRequest(secret, 'POST', '/api/integrations/foodbell/webhook', body))
      .send(body);
  };
  const waitFor = async (check: () => Promise<boolean>) => {
    for (let i = 0; i < 50; i++) {
      if (await check()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('timed out');
  };

  beforeAll(async () => {
    fake = fakeFoodbell();
    fake.state.snapshot = snapshot([deal('d1'), deal('d2', { title: 'Free garlic bread with any pizza', kind: 'free_item', value: 0, label: 'Free item', code: 'GARLIC', minOrder: 0, terms: null })]);
    await new Promise<void>((resolve) => fake.server.listen(0, '127.0.0.1', resolve));
    process.env.FOODBELL_API_URL = `http://127.0.0.1:${(fake.server.address() as AddressInfo).port}/api`;
    process.env.FOODBELL_SHARED_SECRET = SECRET;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true, logger: ['error'] }));
    const connection = app.get<Connection>(getConnectionToken());
    await connection.dropDatabase();
    await Promise.all(Object.values(connection.models).map((m) => m.syncIndexes()));
    await app.listen(0, '127.0.0.1');
    http = app.getHttpServer();
    offers = app.get(getModelToken(Offer.name));
    businesses = app.get(getModelToken(Business.name));
    menuItems = app.get(getModelToken(MenuItem.name));

    await app.get<Model<Plan>>(getModelToken(Plan.name)).insertMany(MVP_PLANS.map((p) => ({ ...p, stripe: {} })));
    const jwt = app.get(JwtService, { strict: false });
    await app.get<Model<User>>(getModelToken(User.name), { strict: false }).insertMany([
      { _id: ownerId, name: 'Marco Rossi', email: 'owner@foodbell-e2e.test', role: Role.BUSINESS_OWNER, emailVerifiedAt: new Date(), passwordHash: 'x' },
      { _id: staffId, name: 'Gina Staff', email: 'staff@foodbell-e2e.test', role: Role.BUSINESS_STAFF, emailVerifiedAt: new Date(), passwordHash: 'x' },
    ]);
    tokens.owner = jwt.sign({ sub: String(ownerId), email: 'owner@foodbell-e2e.test', role: Role.BUSINESS_OWNER, name: 'Marco Rossi' });
    tokens.staff = jwt.sign({ sub: String(staffId), email: 'staff@foodbell-e2e.test', role: Role.BUSINESS_STAFF, name: 'Gina Staff' });
    const business = await businesses.create({
      name: 'Bella Napoli',
      slug: 'bella-napoli',
      postcode: 'LS6 3HN',
      phone: '0113 496 0101',
      town: 'Leeds',
      verificationLevel: VerificationLevel.VERIFIED,
      verifiedAt: new Date(),
      ownerId,
      members: [
        { userId: ownerId, role: BusinessMemberRole.OWNER, addedAt: new Date() },
        { userId: staffId, role: BusinessMemberRole.STAFF, addedAt: new Date() },
      ],
      ...deriveBusinessIdentity({ name: 'Bella Napoli', postcode: 'LS6 3HN', phone: '0113 496 0101' }),
    });
    businessId = String(business._id);
    // Typed in by the owner before connecting
    await menuItems.create({ businessId: business._id, section: 'Salads', name: 'House salad', price: 5 });
    await app.get<Model<Subscription>>(getModelToken(Subscription.name)).create({
      businessId: business._id,
      userId: ownerId,
      planKey: 'professional',
      interval: 'monthly',
      price: 39,
      status: SubscriptionStatus.ACTIVE,
      currentPeriodEnd: new Date(Date.now() + 20 * 24 * 3600_000),
    });
  });

  afterAll(async () => {
    delete process.env.FOODBELL_API_URL;
    delete process.env.FOODBELL_SHARED_SECRET;
    await app?.close();
    await new Promise((r) => fake?.server.close(r));
  });

  it('only lets an owner connect, and only with the code from Foodbell', async () => {
    await request(http).post(`/api/businesses/${businessId}/foodbell/connect`).set(as('staff')).send({ code: CODE }).expect(403);
    const wrong = await request(http).post(`/api/businesses/${businessId}/foodbell/connect`).set(as('owner')).send({ code: 'AAAA-BBBB' }).expect(400);
    expect(wrong.body.message).toContain('not valid or has expired');
  });

  // Foodbell's own words and status stay in the log: the owner gets a message, and never a 401 (it signs them out)
  it.each([
    ['a signature it rejects', 401, '{"code":"UNAUTHORIZED","message":"Invalid or missing signature"}', 503, 'setup problem'],
    ['a store that is connected elsewhere', 409, '{"code":"CONFLICT","message":"internal words"}', 409, 'already be connected'],
    ['too many requests', 429, '{"message":"internal words"}', 503, 'too many requests'],
    ['a crash', 500, '{"message":"internal words"}', 503, 'problem on its side'],
    ['no secret on its side', 503, '{"code":"NOT_CONFIGURED","message":"internal words"}', 503, 'problem on its side'],
    ['a proxy error page', 502, '<html>Bad gateway</html>', 503, 'problem on its side'],
    ['a page that is not the API', 200, '<html></html>', 503, 'unexpected answer'],
    ['a missing route, which is not a bad code', 404, '<pre>Cannot POST</pre>', 503, 'unexpected answer'],
  ])('explains a connection Foodbell refuses: %s', async (_name, status, body, expected, message) => {
    fake.state.refuse = { status, body };
    try {
      const res = await request(http).post(`/api/businesses/${businessId}/foodbell/connect`).set(as('owner')).send({ code: CODE }).expect(expected);
      expect(res.body.message).toContain(message);
      expect(res.body.message).not.toMatch(/internal|signature/i);
      expect((await businesses.findById(businessId).lean())?.foodbell).toBeUndefined();
    } finally {
      fake.state.refuse = null;
    }
  });

  it('connects and mirrors the profile, hours, menu and deals', async () => {
    const res = await request(http).post(`/api/businesses/${businessId}/foodbell/connect`).set(as('owner')).send({ code: CODE }).expect(201);
    expect(res.body.connection).toMatchObject({ storeId: STORE_ID, status: 'connected', domain: 'bellanapoli.foodbell.co.uk' });
    expect(fake.state.seen.every((r) => r.signatureOk)).toBe(true);

    const business = await businesses.findById(businessId).lean();
    expect(business).toMatchObject({
      isFoodbellClient: true,
      orderUrl: 'https://bellanapoli.foodbell.co.uk',
      description: 'Wood-fired pizza since 1998.',
      delivery: true,
      collection: false,
      logoUrl: 'https://cdn.foodbell.test/logo.png',
    });
    expect(business?.openingHours).toMatchObject({ monday: '11:00–22:00', tuesday: 'Closed' });
    expect(business?.openingHoursSource).toBe('foodbell');
    expect(business?.socialLinks).toMatchObject({ instagram: 'https://instagram.com/bellanapoli' });

    const menu = await menuItems.find({ businessId, source: 'foodbell' }).sort({ sortOrder: 1 }).lean();
    expect(menu.map((m) => [m.name, m.price, m.section, m.source])).toEqual([
      ['Margherita', 8, 'Pizzas', 'foodbell'],
      ['Garlic bread', 3.5, 'Sides', 'foodbell'],
    ]);
    expect(menu[0].description).toContain('12" £10.50');
    // The Foodbell menu is the menu: the owner's own dish waits behind it, and Foodbell dishes change in Foodbell
    const profile = await request(http).get('/api/businesses/bella-napoli').expect(200);
    expect(profile.body.menu.map((m: { name: string }) => m.name).sort()).toEqual(['Garlic bread', 'Margherita']);
    await request(http).delete(`/api/businesses/${businessId}/menu/${menu[0]._id}`).set(as('owner')).expect(400);

    // Verified, on Professional (auto-approve, coupon codes): both deals go live
    const live = await offers.find({ businessId, 'external.provider': 'foodbell' }).sort({ createdAt: 1 }).lean();
    expect(live.map((o) => [o.external?.id, o.status, o.displayLabel, o.redemptionType, o.code ?? null])).toEqual([
      ['d1', OfferStatus.ACTIVE, '20% off', 'direct_link', null],
      ['d2', OfferStatus.ACTIVE, 'Free item', 'code', 'GARLIC'],
    ]);
    expect(live[0].redemptionUrl).toMatch(/^https:\/\/bellanapoli\.foodbell\.co\.uk\/?$/);
    expect(res.body.connection.summary.skipped).toEqual([{ id: 'g1', title: 'Spin-the-wheel prize', reason: 'personal' }]);
  });

  it('keeps synced deals managed in Foodbell: no edits or deletes here, pausing is fine', async () => {
    const d1 = await offers.findOne({ businessId, 'external.id': 'd1' }).lean();
    const edit = await request(http).patch(`/api/offers/${d1!._id}`).set(as('staff')).send({ title: 'My own words for this deal', discountType: 'percent', value: 25, redemptionType: 'direct_link' }).expect(400);
    expect(edit.body).toMatchObject({ code: 'mirrored_offer' });
    await request(http).delete(`/api/offers/${d1!._id}`).set(as('owner')).expect(400);
    await request(http).post(`/api/offers/${d1!._id}/pause`).set(as('staff')).expect(201);
    await request(http).post(`/api/offers/${d1!._id}/resume`).set(as('staff')).expect(201);
    const listed = await request(http).get(`/api/businesses/${businessId}/offers/manage`).set(as('staff')).expect(200);
    expect(listed.body.offers.find((o: { _id: string }) => o._id === String(d1!._id)).external).toMatchObject({ provider: 'foodbell', id: 'd1' });
    const pub = await request(http).get(`/api/offers/${d1!._id}`).expect(200);
    expect(pub.body.external).toBeUndefined();
    expect(pub.body.businessId?.foodbell).toBeUndefined();
  });

  it('rejects webhooks without the right signature', async () => {
    await webhook({ id: 'e0', type: 'store.updated', storeId: STORE_ID }, 'wrong-secret').expect(400);
    await request(http).post('/api/integrations/foodbell/webhook').send({ type: 'store.updated', storeId: STORE_ID }).expect(400);
  });

  it('re-syncs when Foodbell says the store changed: updates, ends and adds offers', async () => {
    fake.state.snapshot = snapshot([deal('d1', { value: 25, label: '25% off', title: '25% off orders over £15' }), deal('d3', { title: 'Free delivery over £20', kind: 'free_delivery', value: 0, label: 'Free delivery', minOrder: 20 })]);
    await webhook({ id: 'e1', type: 'store.updated', storeId: STORE_ID }).expect(200);
    await waitFor(async () => (await offers.countDocuments({ businessId, 'external.id': 'd3' })) === 1);
    await waitFor(async () => (await offers.findOne({ businessId, 'external.id': 'd2' }).lean())?.status === OfferStatus.EXPIRED);
    const d1 = await offers.findOne({ businessId, 'external.id': 'd1' }).lean();
    expect(d1).toMatchObject({ value: 25, displayLabel: '25% off', status: OfferStatus.ACTIVE });
  });

  // Foodbell's settings turn a phone saved as digits into a number, which once stopped every sync of that store
  it('syncs a store whose phone arrives as a number, and knows it for the same phone', async () => {
    const before = (await businesses.findById(businessId).lean())!.foodbell!.lastSyncAt!;
    const current = fake.state.snapshot;
    fake.state.snapshot = { ...current, store: { ...(current.store as object), phone: 441134960101 } };
    try {
      const res = await request(http).post(`/api/businesses/${businessId}/foodbell/sync`).set(as('owner')).expect(201);
      expect(res.body.lastSyncError).toBeNull();
      expect(new Date(res.body.lastSyncAt).getTime()).toBeGreaterThan(before.getTime());
      expect(res.body.summary.differences).toEqual([]);
    } finally {
      fake.state.snapshot = current;
    }
  });

  // What went wrong is for the log and admins, wherever the owner could come across it
  const expectOwnerSeesOnly = async (message: string | null, hidden: RegExp) => {
    const page = await request(http).get(`/api/businesses/${businessId}/foodbell`).set(as('owner')).expect(200);
    expect(page.body.connection.lastSyncError).toBe(message);
    const dashboard = await request(http).get(`/api/businesses/${businessId}/manage`).set(as('owner')).expect(200);
    const mine = await request(http).get('/api/businesses/mine').set(as('owner')).expect(200);
    for (const body of [page.body, dashboard.body, mine.body]) expect(JSON.stringify(body)).not.toMatch(hidden);
  };

  it('tells the owner only that a sync didn’t finish, and keeps the connection and Foodbell’s reason', async () => {
    fake.state.refuse = { status: 401, body: '{"code":"UNAUTHORIZED","message":"Invalid or missing signature"}' };
    try {
      const res = await request(http).post(`/api/businesses/${businessId}/foodbell/sync`).set(as('owner')).expect(503);
      expect(res.body.message).toBe(SYNC_UNFINISHED);
      expect((await businesses.findById(businessId).lean())?.foodbell).toMatchObject({ status: 'connected', lastSyncError: 'Invalid or missing signature' });
      await expectOwnerSeesOnly(SYNC_UNFINISHED, /signature/i);
    } finally {
      fake.state.refuse = null;
    }
    const again = await request(http).post(`/api/businesses/${businessId}/foodbell/sync`).set(as('owner')).expect(201);
    expect(again.body.lastSyncError).toBeNull();
  });

  it('keeps our own errors from the owner too', async () => {
    const broken = () => {
      throw new TypeError('value.replace is not a function');
    };
    const menu = jest.spyOn(menuItems, 'deleteMany').mockImplementationOnce(broken);
    const failed = await request(http).post(`/api/businesses/${businessId}/foodbell/sync`).set(as('owner')).expect(503);
    menu.mockRestore();
    expect(failed.body.message).toBe(SYNC_UNFINISHED);
    await expectOwnerSeesOnly(SYNC_UNFINISHED, /is not a function/);

    // One part of the sync failing is listed on the page as left out, with a reason that is ours to show
    const profile = jest.spyOn(app.get(BusinessesService), 'update').mockImplementationOnce(broken);
    const partly = await request(http).post(`/api/businesses/${businessId}/foodbell/sync`).set(as('owner')).expect(201);
    profile.mockRestore();
    expect(partly.body.summary.skipped).toContainEqual({ id: 'profile', title: 'Profile', reason: 'Something went wrong on our side with this one' });
    await expectOwnerSeesOnly(null, /is not a function/);
  });

  it('counts orders Foodbell reports, once each, in the owner’s insights', async () => {
    const d1 = await offers.findOne({ businessId, 'external.id': 'd1' }).lean();
    const order = { id: 'e2', type: 'order.completed', storeId: STORE_ID, data: { orderId: 'o1', clickId: 'clk_123456', campaign: String(d1!._id), total: 24.5, orderType: 'delivery' } };
    await webhook(order).expect(200);
    await webhook({ ...order, id: 'e3' }).expect(200);
    const events = await app.get<Model<AnalyticsEvent>>(getModelToken(AnalyticsEvent.name)).find({ eventName: 'partner_order' }).lean();
    expect(events).toHaveLength(1);
    expect(String(events[0].offerId)).toBe(String(d1!._id));

    const insights = await request(http).get(`/api/businesses/${businessId}/insights?days=30`).set(as('owner')).expect(200);
    expect(insights.body.totals.foodbellOrders).toBe(1);
    expect(insights.body.foodbellRevenue).toBe(24.5);
    const status = await request(http).get(`/api/businesses/${businessId}/foodbell`).set(as('staff')).expect(200);
    expect(status.body.last30Days).toEqual({ orders: 1, revenue: 24.5 });
  });

  it('ignores events for stores that are not connected', async () => {
    const res = await webhook({ id: 'e4', type: 'store.updated', storeId: '6ac000000000000000000fff' }).expect(200);
    expect(res.body).toEqual({ received: true, ignored: true });
  });

  it('disconnects: Foodbell is told, its deals end, the listing stays', async () => {
    await request(http).post(`/api/businesses/${businessId}/foodbell/disconnect`).set(as('staff')).expect(403);
    const res = await request(http).post(`/api/businesses/${businessId}/foodbell/disconnect`).set(as('owner')).expect(201);
    expect(res.body.connection.status).toBe('disconnected');
    expect(fake.state.connectedBusiness).toBeNull();
    const remaining = await offers.countDocuments({ businessId, 'external.provider': 'foodbell', status: { $ne: OfferStatus.EXPIRED } });
    expect(remaining).toBe(0);
    expect((await businesses.findById(businessId).lean())?.isFoodbellClient).toBe(false);
    // The owner's own menu shows again; the Foodbell copy goes
    expect((await menuItems.find({ businessId }).lean()).map((m) => m.name)).toEqual(['House salad']);
  });

  it('notices on a sync that the store was disconnected in Foodbell', async () => {
    await request(http).post(`/api/businesses/${businessId}/foodbell/connect`).set(as('owner')).send({ code: CODE }).expect(201);
    fake.state.connectedBusiness = null;
    const res = await request(http).post(`/api/businesses/${businessId}/foodbell/sync`).set(as('owner')).expect(400);
    expect(res.body.message).toContain('no longer connected');
    expect((await businesses.findById(businessId).lean())?.foodbell?.status).toBe('disconnected');
  });

  it('connects even when the first sync fails, and the next one catches up', async () => {
    const menu = jest.spyOn(menuItems, 'deleteMany').mockImplementationOnce(() => {
      throw new TypeError('value.replace is not a function');
    });
    const res = await request(http).post(`/api/businesses/${businessId}/foodbell/connect`).set(as('owner')).send({ code: CODE }).expect(201);
    menu.mockRestore();
    expect(res.body.connection).toMatchObject({ status: 'connected', lastSyncAt: null, lastSyncError: SYNC_UNFINISHED });
    const synced = await request(http).post(`/api/businesses/${businessId}/foodbell/sync`).set(as('owner')).expect(201);
    expect(synced.body).toMatchObject({ lastSyncError: null, lastSyncAt: expect.any(String) });
  });
});
