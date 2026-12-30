import { JwtService } from '@nestjs/jwt';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { DateTime } from 'luxon';
import type { Server } from 'node:http';
import { Connection, Model, Types } from 'mongoose';
import type Stripe from 'stripe';
import request from 'supertest';
import { AddonsService } from '../../src/addons/addons.service';
import { LocalDealsService } from '../../src/addons/local-deals.service';
import { OrderLinksService } from '../../src/addons/order-links.service';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { unsubscribeLink } from '../../src/campaigns/campaigns.service';
import { StripeService } from '../../src/billing/stripe.service';
import { deriveBusinessIdentity } from '../../src/common/business-identity';
import { BusinessMemberRole, BusinessStatus, DiscountType, OfferStatus, PaymentStatus, RedemptionType, Role, VerificationLevel } from '../../src/common/enums';
import { MVP_PLANS } from '../../src/seed/mvp-defaults';
import { AddonKey, AddonOrder, AddonOrderStatus, AddonProduct } from '../../src/schemas/addon.schema';
import { AnalyticsEvent } from '../../src/schemas/analytics-event.schema';
import { Business } from '../../src/schemas/business.schema';
import { EmailLog } from '../../src/schemas/email.schema';
import { FIRST_DEALS_WORDING } from '../../src/common/local-deals';
import { Notification } from '../../src/schemas/notification.schema';
import { Offer } from '../../src/schemas/offer.schema';
import { Payment } from '../../src/schemas/payment.schema';
import { Plan } from '../../src/schemas/plan.schema';
import { User, UserStatus } from '../../src/schemas/user.schema';
import { FetchDeniedError, FetchFailedError } from '../../src/scraper/safety/errors';
import { SafeFetchService } from '../../src/scraper/safety/safe-fetch.service';

const LEEDS = [-1.5734, 53.8188];
const DAY = 24 * 3600_000;
/** A UK time some days from now. */
const ukTime = (days: number, hour: number) => DateTime.now().setZone('Europe/London').plus({ days }).set({ hour, minute: 0, second: 0, millisecond: 0 }).toJSDate();

/**
 * Add-ons: a quiet-day alert only reaches people nearby who turned on local deals, never more often than the weekly
 * limit, and is refunded when it can't go out; it stays off sale until an admin switches it on with Stripe connected, and
 * a test takeaway can try it all before that; work the team does goes through a queue; Foodbell is offered to takeaways
 * customers can't order from online, and their requests reach the Foodbell team.
 */
describe('add-ons', () => {
  let app: NestExpressApplication;
  let http: Server;
  let users: Model<User>;
  let businesses: Model<Business>;
  let offers: Model<Offer>;
  let orders: Model<AddonOrder>;
  let payments: Model<Payment>;
  let emails: Model<EmailLog>;
  let notes: Model<Notification>;
  let products: Model<AddonProduct>;
  let events: Model<AnalyticsEvent>;
  let stripeMode: jest.SpyInstance;
  let service: AddonsService;
  let deals: LocalDealsService;
  let links: OrderLinksService;

  const people = {
    admin: { _id: new Types.ObjectId(), role: Role.SUPER_ADMIN },
    staff: { _id: new Types.ObjectId(), role: Role.MODERATOR },
    owner: { _id: new Types.ObjectId(), role: Role.BUSINESS_OWNER },
    helper: { _id: new Types.ObjectId(), role: Role.BUSINESS_STAFF },
    stranger: { _id: new Types.ObjectId(), role: Role.CUSTOMER },
  };
  const tokens = {} as Record<keyof typeof people, string>;
  let ip = 0;
  const call = (method: 'get' | 'post' | 'patch', path: string, who: keyof typeof people, body?: object) => {
    const req = request(http)[method](`/api${path}`).set('Authorization', `Bearer ${tokens[who]}`).set('X-Forwarded-For', `10.2.${Math.floor(++ip / 250)}.${ip % 250}`);
    return body ? req.send(body) : req;
  };

  let count = 0;
  const takeaway = (extra: Partial<Business> = {}) => {
    const name = `Quiet Curry ${++count}`;
    const postcode = `LS6 ${count % 10}AA`;
    return businesses.create({
      name,
      slug: name.toLowerCase().replace(/\s/g, '-'),
      postcode,
      town: 'Leeds',
      phone: '0113 496 0001',
      status: BusinessStatus.ACTIVE,
      verificationLevel: VerificationLevel.VERIFIED,
      ownerId: people.owner._id,
      members: [
        { userId: people.owner._id, role: BusinessMemberRole.OWNER, addedAt: new Date() },
        { userId: people.helper._id, role: BusinessMemberRole.STAFF, addedAt: new Date() },
      ],
      location: { type: 'Point', coordinates: LEEDS },
      ...deriveBusinessIdentity({ name, postcode, phone: '0113 496 0001' }),
      ...extra,
    } as Business);
  };
  const deal = (business: { _id: Types.ObjectId }, extra: Partial<Offer> = {}) =>
    offers.create({
      businessId: business._id,
      title: 'Two curries for one',
      discountType: DiscountType.PERCENT,
      value: 50,
      displayLabel: '2 for 1',
      redemptionType: RedemptionType.PHONE,
      status: OfferStatus.ACTIVE,
      publishedAt: new Date(),
      contentFingerprint: `deal-${++count}`,
      ...extra,
    });
  const customer = (extra: Partial<User> = {}) => {
    const n = ++count;
    return users.create({
      name: `Customer ${n}`,
      email: `customer${n}@example.test`,
      emailVerifiedAt: new Date(),
      postcode: 'LS6 1AA',
      localDeals: true,
      localDealsPoint: { type: 'Point', coordinates: [-1.57, 53.82] },
      localDealsArea: 'LS6',
      localDealsPerWeek: 2,
      ...extra,
    });
  };
  const alert = async (business: { _id: Types.ObjectId }, offer: { _id: Types.ObjectId }, sendAt: Date) => {
    const res = await call('post', `/businesses/${business._id}/addons/orders`, 'owner', { productKey: AddonKey.QUIET_DAY_ALERT, offerId: String(offer._id), sendAt: sendAt.toISOString() }).expect(201);
    return orders.findById(res.body.orderId).orFail();
  };
  const setAlert = (values: object, who: keyof typeof people = 'admin') => call('patch', `/admin/addons/products/${AddonKey.QUIET_DAY_ALERT}`, who, values);
  const sentTo = async (order: { _id: Types.ObjectId }) => (await emails.find({ template: `addon:${order._id}` }).sort({ to: 1 }).lean()).map((e) => e.to);
  const statusOf = async (order: { _id: Types.ObjectId }) => (await orders.findById(order._id).lean())!.status;

  beforeAll(async () => {
    // Postcodes are looked up in the offline table
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true, logger: false }));
    const connection = app.get<Connection>(getConnectionToken());
    await connection.dropDatabase();
    await Promise.all(Object.values(connection.models).map((m) => m.syncIndexes()));
    await app.listen(0, '127.0.0.1');
    http = app.getHttpServer();
    const model = <T>(name: string) => app.get<Model<T>>(getModelToken(name), { strict: false });
    users = model(User.name);
    businesses = model(Business.name);
    offers = model(Offer.name);
    orders = model(AddonOrder.name);
    payments = model(Payment.name);
    emails = model(EmailLog.name);
    notes = model(Notification.name);
    products = model(AddonProduct.name);
    events = model(AnalyticsEvent.name);
    service = app.get(AddonsService, { strict: false });
    deals = app.get(LocalDealsService, { strict: false });
    links = app.get(OrderLinksService, { strict: false });
    await model<Plan>(Plan.name).insertMany(MVP_PLANS.map((p) => ({ ...p, stripe: {} })));
    const jwt = app.get(JwtService, { strict: false });
    for (const [key, person] of Object.entries(people)) {
      const user = { ...person, name: key, email: `${key}@addons.test` };
      await users.create({ ...user, emailVerifiedAt: new Date(), passwordHash: 'x' });
      tokens[key as keyof typeof people] = jwt.sign({ sub: String(user._id), email: user.email, role: user.role, name: user.name });
    }
    // As if Stripe were connected and taking real payments; without its client, a payment goes through at once
    stripeMode = jest.spyOn(app.get(StripeService, { strict: false }), 'mode').mockResolvedValue('live');
    expect((await call('get', '/admin/addons/alert', 'admin').expect(200)).body.product).toMatchObject({ active: false, approvalRequired: true, perWeek: 2, minReach: 20, price: 4.99 });
    // Three people are enough here, and most of these go out without being looked at first
    await setAlert({ minReach: 3, approvalRequired: false, active: true }).expect(200);
  });

  beforeEach(async () => {
    await users.deleteMany({ email: /@example\.test$/ });
    stripeMode.mockResolvedValue('live');
  });

  afterAll(async () => {
    await app?.close();
    jest.restoreAllMocks();
  });

  describe('agreeing to local deals', () => {
    it('is off until the customer turns it on, needs a postcode, and keeps only a rough position', async () => {
      const id = people.stranger._id;
      expect((await users.findById(id).lean())!.localDeals).toBe(false);
      const refused = await call('patch', '/users/me', 'stranger', { localDeals: true }).expect(400);
      expect(refused.body.code).toBe('postcode_needed');
      await call('patch', '/users/me', 'stranger', { localDeals: true, postcode: 'ZZ99 9ZZ' }).expect(400);
      expect((await users.findById(id).lean())!.localDeals).toBe(false);

      const { body: asked } = await request(http).get('/api/users/local-deals').expect(200);
      expect(asked).toMatchObject({ question: 'Want alerts about deals near you?', perWeek: 2 });
      expect(asked.wording).toBe(`${asked.question} ${asked.details}`);
      expect((await call('patch', '/users/me', 'stranger', { localDeals: true, postcode: 'LS6 1AA', localDealsWording: 'Something else' }).expect(400)).body.code).toBe('wording_changed');
      expect((await users.findById(id).lean())!.localDeals).toBe(false);

      const on = await call('patch', '/users/me', 'stranger', { localDeals: true, postcode: 'ls61aa', localDealsWording: asked.wording }).expect(200);
      expect(on.body.localDeals).toBe(true);
      const user = await users.findById(id).lean();
      expect(user!.localDealsPoint!.coordinates).toEqual([-1.57, 53.82]);
      // What they agreed to: when, the words, and where they were
      expect(user!.localDealsConsentAt).toBeInstanceOf(Date);
      expect(user).toMatchObject({ localDealsWording: asked.wording, localDealsPerWeek: 2, localDealsArea: 'LS6' });
      expect(user!.localDealsEndedAt).toBeUndefined();
      // Marketing emails are a separate choice
      expect(user!.marketingEmails).toBe(false);

      await call('patch', '/users/me', 'stranger', { postcode: 'M14 5TQ' }).expect(200);
      const moved = await users.findById(id).lean();
      expect(moved!.localDealsPoint!.coordinates).toEqual([-2.23, 53.45]);
      expect(moved).toMatchObject({ localDealsArea: 'M14', localDealsConsentAt: user!.localDealsConsentAt });
      // Taking the postcode off turns it off
      expect((await call('patch', '/users/me', 'stranger', { postcode: '' }).expect(200)).body.localDeals).toBe(false);
      const off = await users.findById(id).lean();
      expect(off!.localDealsPoint).toBeUndefined();
      expect(off!.localDealsEndedAt).toBeInstanceOf(Date);
      expect(off!.localDealsWording).toBe(asked.wording);
    });

    it('is asked separately from following a takeaway', async () => {
      const shop = await takeaway();
      await call('post', '/users/me/follow', 'stranger', { businessId: String(shop._id) }).expect(201);
      expect((await users.findById(people.stranger._id).lean())!.localDeals).toBe(false);
      await call('post', '/users/me/follow', 'stranger', { businessId: String(shop._id) }).expect(201);
    });

    it('keeps the first wording for people who agreed before it was saved', async () => {
      const [old, never] = [await customer({ localDealsPerWeek: undefined, localDealsArea: undefined }), await customer({ localDeals: false, localDealsPerWeek: undefined, localDealsArea: undefined })];
      await deals.onModuleInit();
      await deals.locateMissing();
      expect(await users.findById(old._id).lean()).toMatchObject({ localDealsWording: FIRST_DEALS_WORDING, localDealsPerWeek: 2, localDealsArea: 'LS6' });
      expect(await users.findById(never._id).lean()).not.toHaveProperty('localDealsWording');
    });

    it('is counted by area for staff only', async () => {
      await Promise.all([customer(), customer(), customer({ localDealsArea: 'LS8' }), customer({ localDeals: false }), customer({ emailVerifiedAt: undefined }), customer({ status: UserStatus.BANNED })]);
      const { body } = await call('get', '/admin/addons/alert-audience', 'staff').expect(200);
      expect(body).toMatchObject({ total: 3, unconfirmed: 1, areas: [{ area: 'LS6', people: 2 }, { area: 'LS8', people: 1 }] });
      await call('get', '/admin/addons/alert-audience', 'owner').expect(403);
    });

    it('stops from the link in the email, without signing in', async () => {
      const user = await customer();
      const query = Object.fromEntries(new URL(unsubscribeLink(String(user._id), 'deals')).searchParams);
      await request(http).post('/api/users/unsubscribe').send({ ...query, c: 'email' }).expect(400);
      const res = await request(http).post('/api/users/unsubscribe').send(query).expect(200);
      expect(res.body).toEqual({ unsubscribed: true, channel: 'deals' });
      const after = await users.findById(user._id).lean();
      expect(after!.localDeals).toBe(false);
      expect(after!.localDealsPoint).toBeUndefined();
      expect(await deals.claim(user._id, new Types.ObjectId(), new Date())).toBe(false);
    });

    it('looks again for a postcode it could not place', async () => {
      const user = await customer({ localDealsPoint: undefined });
      await deals.locateMissing();
      expect((await users.findById(user._id).lean())!.localDealsPoint!.coordinates).toEqual([-1.57, 53.82]);
    });
  });

  describe('a quiet-day alert', () => {
    it('is for owners of verified takeaways, and never shows what things cost us', async () => {
      const shop = await takeaway();
      await call('patch', `/admin/addons/products/${AddonKey.PROMO_VIDEO}`, 'admin', { cost: 12.5, deliveryDays: 5, active: true }).expect(200);
      const page = await call('get', `/businesses/${shop._id}/addons`, 'owner').expect(200);
      expect(page.body.products.map((p: { key: string }) => p.key)).toEqual(expect.arrayContaining([AddonKey.QUIET_DAY_ALERT, AddonKey.PROMO_VIDEO]));
      expect(JSON.stringify(page.body)).not.toContain('"cost"');
      expect(page.body.products.find((p: { key: string }) => p.key === AddonKey.QUIET_DAY_ALERT).price).toMatchObject({ amount: 4.99, vat: 1, total: 5.99 });
      await call('get', `/businesses/${shop._id}/addons`, 'helper').expect(403);
      await call('get', `/businesses/${shop._id}/addons`, 'stranger').expect(403);
      await call('get', '/admin/addons/products', 'staff').expect(403);

      const unverified = await takeaway({ verificationLevel: VerificationLevel.CLAIM_PENDING });
      const res = await call('post', `/businesses/${unverified._id}/addons/orders`, 'owner', { productKey: AddonKey.PROMO_VIDEO }).expect(403);
      expect(res.body.code).toBe('not_verified');
    });

    it('says how many people it could reach, but not a number small enough to single people out', async () => {
      const shop = await takeaway();
      await Promise.all([customer(), customer()]);
      const few = await call('get', `/businesses/${shop._id}/addons/reach`, 'owner').query({ sendAt: ukTime(1, 18).toISOString() }).expect(200);
      expect(few.body).toMatchObject({ enough: false, reach: null, areas: [], ownArea: 'LS6', minReach: 3, radiusMiles: 4 });
      const offer = await deal(shop);
      const refused = await call('post', `/businesses/${shop._id}/addons/orders`, 'owner', { productKey: AddonKey.QUIET_DAY_ALERT, offerId: String(offer._id), sendAt: ukTime(1, 18).toISOString() }).expect(400);
      expect(refused.body.code).toBe('too_few');
      expect(await payments.countDocuments({ businessId: shop._id })).toBe(0);

      await customer();
      const enough = await call('get', `/businesses/${shop._id}/addons/reach`, 'owner').query({ sendAt: ukTime(1, 18).toISOString() }).expect(200);
      expect(enough.body).toMatchObject({ enough: true, reach: 3, areas: [{ area: 'LS6', reach: 3 }] });
    });

    it('goes to one area when the owner picks one, if enough people there agreed', async () => {
      const shop = await takeaway();
      const offer = await deal(shop);
      const [inArea] = await Promise.all([Promise.all([customer(), customer(), customer()]), customer({ localDealsArea: 'LS8' }), customer({ localDealsArea: 'LS8' })]);
      const at = ukTime(1, 18);
      const { body } = await call('get', `/businesses/${shop._id}/addons/reach`, 'owner').query({ sendAt: at.toISOString() }).expect(200);
      // LS8 has two: not on the list, and not sold
      expect(body).toMatchObject({ reach: 5, areas: [{ area: 'LS6', reach: 3 }] });
      expect((await call('get', `/businesses/${shop._id}/addons/reach`, 'owner').query({ sendAt: at.toISOString(), area: 'ls8' }).expect(200)).body).toMatchObject({ enough: false, reach: null });
      const book = (area: string) => call('post', `/businesses/${shop._id}/addons/orders`, 'owner', { productKey: AddonKey.QUIET_DAY_ALERT, offerId: String(offer._id), sendAt: at.toISOString(), area });
      expect((await book('LS8').expect(400)).body.message).toMatch(/Fewer than 3 people in LS8/);
      await book('Leeds').expect(400);
      const res = await book('LS6').expect(201);
      await service.sendAlert(res.body.orderId, at);
      expect(await sentTo({ _id: res.body.orderId })).toEqual(inArea.map((u) => u.email).sort());
    });

    it('reaches only people nearby who agreed, and says it was paid for', async () => {
      const shop = await takeaway();
      const offer = await deal(shop);
      const agreed = await Promise.all([customer(), customer(), customer()]);
      await Promise.all([
        customer({ localDeals: false }),
        // Agreed to the newsletter, not to this
        customer({ localDeals: false, marketingEmails: true }),
        customer({ emailVerifiedAt: undefined }),
        // Manchester
        customer({ localDealsPoint: { type: 'Point', coordinates: [-2.23, 53.45] } }),
      ]);
      await users.updateOne({ _id: people.owner._id }, { $set: { localDeals: true, localDealsPoint: { type: 'Point', coordinates: [-1.57, 53.82] } } });

      const at = ukTime(1, 18);
      const order = await alert(shop, offer, at);
      expect(order).toMatchObject({ status: AddonOrderStatus.SCHEDULED, price: 4.99, name: 'Quiet-day alert' });
      expect(await payments.findById(order.paymentId).lean()).toMatchObject({ kind: 'addon', total: 5.99, status: PaymentStatus.PAID });

      // Not before its time
      await service.sendAlert(order._id, new Date(at.getTime() - 60_000));
      expect(await statusOf(order)).toBe(AddonOrderStatus.SCHEDULED);
      await service.sendAlert(order._id, at);
      expect(await sentTo(order)).toEqual(agreed.map((u) => u.email).sort());
      expect(await orders.findById(order._id).lean()).toMatchObject({ status: AddonOrderStatus.DONE, audience: 3, sentEmail: 3, sentPush: 0 });

      const email = await emails.findOne({ template: `addon:${order._id}` }).lean();
      expect(email!.subject).toBe(`2 for 1 at ${shop.name}, near you`);
      expect(email!.body).toContain(`Promoted: ${shop.name} paid to send you this deal.`);
      expect(email!.body).toContain('you said yes to alerts about deals near you. You get at most 2 a week');
      expect(email!.body).toContain(`?alert=${order._id}`);
      expect(email!.body).toMatch(/unsubscribe\?u=\w+&c=deals&s=/);
      expect(await notes.findOne({ businessId: shop._id, type: 'addon_alert_sent' }).lean()).toMatchObject({ title: 'Your quiet-day alert reached 3 people nearby', link: '/dashboard/addons' });
      // Once only
      await service.sendAlert(order._id, new Date(at.getTime() + 60_000));
      expect(await sentTo(order)).toHaveLength(3);
      await users.updateOne({ _id: people.owner._id }, { $set: { localDeals: false } });
    });

    it('never sends anyone more than two in a week, whoever they are from', async () => {
      await Promise.all([customer(), customer(), customer()]);
      const [first, second, third, later] = [ukTime(1, 12), ukTime(2, 12), ukTime(5, 12), ukTime(8, 13)];
      const booked: { _id: Types.ObjectId }[] = [];
      for (const at of [first, second, third, later]) {
        const shop = await takeaway();
        booked.push(await alert(shop, await deal(shop), at));
      }
      await service.sendAlert(booked[0]._id, first);
      await service.sendAlert(booked[1]._id, second);
      expect(await sentTo(booked[0])).toHaveLength(3);
      expect(await sentTo(booked[1])).toHaveLength(3);

      // Everyone has had two: the third is not sent, and is paid back
      await service.sendAlert(booked[2]._id, third);
      expect(await sentTo(booked[2])).toHaveLength(0);
      const unsent = await orders.findById(booked[2]._id).lean();
      expect(unsent).toMatchObject({ status: AddonOrderStatus.CANCELLED, cancelReason: 'Too few people nearby could get it' });
      expect(unsent!.refundedAt).toBeInstanceOf(Date);
      expect(await payments.findById(unsent!.paymentId).lean()).toMatchObject({ status: PaymentStatus.REFUNDED, refundedAmount: 5.99 });
      expect((await notes.findOne({ businessId: unsent!.businessId, type: 'addon_cancelled' }).lean())!.body).toBe('Too few people nearby could get it. We’ve refunded you in full.');

      // A week after the first, there is room for one again
      await service.sendAlert(booked[3]._id, later);
      expect(await sentTo(booked[3])).toHaveLength(3);
      const [someone] = await users.find({ email: /@example\.test$/ }).lean();
      expect(await deals.claim(someone._id, new Types.ObjectId(), new Date(later.getTime() + 60_000))).toBe(false);
    });

    it('follows the weekly limit in settings, but never above what someone agreed to', async () => {
      const [two, five] = [await customer(), await customer({ localDealsPerWeek: 5 })];
      await setAlert({ perWeek: 8 }).expect(400);
      await setAlert({ perWeek: 3 }).expect(200);
      expect((await request(http).get('/api/users/local-deals').expect(200)).body.details).toContain('at most 3 a week');
      const at = new Date();
      const taken = async (id: Types.ObjectId, perWeek: number) => {
        await users.updateOne({ _id: id }, { $unset: { localDealsSentAt: 1 } });
        let n = 0;
        for (let i = 0; i < 6; i++) if (await deals.claim(id, new Types.ObjectId(), at, perWeek)) n++;
        return n;
      };
      expect([await taken(two._id, 3), await taken(five._id, 3)]).toEqual([2, 3]);
      expect([await taken(two._id, 1), await taken(five._id, 1)]).toEqual([1, 1]);
      await setAlert({ perWeek: 2 }).expect(200);
    });

    it('gives the last place in someone’s week to one alert only', async () => {
      const user = await customer();
      const at = new Date();
      const claims = await Promise.all(Array.from({ length: 8 }, () => deals.claim(user._id, new Types.ObjectId(), at)));
      expect(claims.filter(Boolean)).toHaveLength(2);
      const same = new Types.ObjectId();
      const other = await customer();
      expect(await deals.claim(other._id, same, at)).toBe(true);
      expect(await deals.claim(other._id, same, at)).toBe(false);
    });

    it('carries on after an interruption without sending twice', async () => {
      const shop = await takeaway();
      const agreed = await Promise.all([customer(), customer(), customer(), customer()]);
      const at = ukTime(1, 18);
      const order = await alert(shop, await deal(shop), at);
      // As if the server stopped after two people, before it could note where it was
      await orders.updateOne({ _id: order._id }, { $set: { status: AddonOrderStatus.SENDING, startedAt: at, audience: 4, lockedUntil: new Date(at.getTime() + 60_000), sentEmail: 0 } });
      for (const user of agreed.slice(0, 2)) await deals.claim(user._id, order._id, at);
      await service.sendAlert(order._id, at);
      expect(await sentTo(order)).toHaveLength(0);
      await service.sendAlert(order._id, new Date(at.getTime() + 2 * 60_000));
      expect(await sentTo(order)).toEqual(agreed.slice(2).map((u) => u.email).sort());
      expect(await statusOf(order)).toBe(AddonOrderStatus.DONE);
    });

    it('is refused at night, for a deal that is over by then, and for someone else’s deal', async () => {
      const shop = await takeaway();
      await Promise.all([customer(), customer(), customer()]);
      const offer = await deal(shop, { endsAt: ukTime(2, 12) });
      const book = (sendAt: Date, offerId = String(offer._id)) => call('post', `/businesses/${shop._id}/addons/orders`, 'owner', { productKey: AddonKey.QUIET_DAY_ALERT, offerId, sendAt: sendAt.toISOString() });
      // 11:00 up to 21:00
      expect((await book(ukTime(1, 21)).expect(400)).body.code).toBe('quiet_hours');
      expect((await book(ukTime(1, 10)).expect(400)).body.code).toBe('quiet_hours');
      expect((await book(ukTime(3, 12)).expect(400)).body.message).toMatch(/ended by then/);
      await book(ukTime(20, 12)).expect(400);
      await book(new Date(Date.now() - 3600_000)).expect(400);
      const theirs = await deal(await takeaway());
      await book(ukTime(1, 12), String(theirs._id)).expect(404);
      expect(await orders.countDocuments({ businessId: shop._id })).toBe(0);
    });

    it('is paid back when the deal was paused, or its time was missed', async () => {
      const shop = await takeaway();
      await Promise.all([customer(), customer(), customer()]);
      const at = ukTime(1, 12);
      const paused = await deal(shop);
      const [one, two] = [await alert(shop, paused, at), await alert(shop, await deal(shop), at)];
      await offers.collection.updateOne({ _id: paused._id }, { $set: { status: OfferStatus.PAUSED } });
      await service.sendAlert(one._id, at);
      await service.sendAlert(two._id, new Date(at.getTime() + 4 * 3600_000));
      expect(await orders.findById(one._id).lean()).toMatchObject({ status: AddonOrderStatus.CANCELLED, cancelReason: 'The deal isn’t live' });
      expect(await orders.findById(two._id).lean()).toMatchObject({ status: AddonOrderStatus.CANCELLED, cancelReason: 'We couldn’t send it at the time you picked' });
      expect(await payments.countDocuments({ businessId: shop._id, status: PaymentStatus.REFUNDED })).toBe(2);
      expect(await emails.countDocuments({ template: { $in: [`addon:${one._id}`, `addon:${two._id}`] } })).toBe(0);
    });

    it('is not sold without Stripe taking real payments, and an admin can’t switch it on', async () => {
      const shop = await takeaway();
      await Promise.all([customer(), customer(), customer()]);
      const offer = await deal(shop);
      const book = () => call('post', `/businesses/${shop._id}/addons/orders`, 'owner', { productKey: AddonKey.QUIET_DAY_ALERT, offerId: String(offer._id), sendAt: ukTime(1, 18).toISOString() });
      const keys = async () => (await call('get', `/businesses/${shop._id}/addons`, 'owner').expect(200)).body.products.map((p: { key: string }) => p.key);
      for (const mode of [null, 'test']) {
        stripeMode.mockResolvedValue(mode);
        // On, but the key was taken out
        expect(await keys()).not.toContain(AddonKey.QUIET_DAY_ALERT);
        await book().expect(400);
        await setAlert({ active: false }).expect(200);
        expect((await setAlert({ active: true }).expect(400)).body.code).toBe('stripe_needed');
        stripeMode.mockResolvedValue('live');
        expect(await keys()).not.toContain(AddonKey.QUIET_DAY_ALERT);
        await book().expect(400);
        await setAlert({ active: true }, 'staff').expect(403);
        await setAlert({ active: true }).expect(200);
      }
      expect(await keys()).toContain(AddonKey.QUIET_DAY_ALERT);
      expect(await orders.countDocuments({ businessId: shop._id })).toBe(0);
    });

    it('comes off sale once when this version first starts, and stays as the admin leaves it after that', async () => {
      const key = AddonKey.QUIET_DAY_ALERT;
      // As the first release left it
      await products.updateOne({ key }, { $set: { active: true, price: 6.5 }, $unset: { approvalRequired: 1, perWeek: 1 } });
      await service.onModuleInit();
      expect(await products.findOne({ key }).lean()).toMatchObject({ active: false, approvalRequired: true, perWeek: 2, price: 6.5 });
      await setAlert({ active: true, approvalRequired: false, price: 4.99 }).expect(200);
      await service.onModuleInit();
      expect(await products.findOne({ key }).lean()).toMatchObject({ active: true, approvalRequired: false });
    });

    it('is only sold to, and sent for, verified takeaways', async () => {
      const shop = await takeaway();
      await Promise.all([customer(), customer(), customer()]);
      const at = ukTime(1, 18);
      const order = await alert(shop, await deal(shop), at);
      await businesses.updateOne({ _id: shop._id }, { $set: { verificationLevel: VerificationLevel.CLAIM_PENDING } });
      const refused = await call('post', `/businesses/${shop._id}/addons/orders`, 'owner', { productKey: AddonKey.QUIET_DAY_ALERT, offerId: String((await deal(shop))._id), sendAt: at.toISOString() }).expect(403);
      expect(refused.body.code).toBe('not_verified');
      await service.sendAlert(order._id, at);
      expect(await sentTo(order)).toHaveLength(0);
      expect(await orders.findById(order._id).lean()).toMatchObject({ status: AddonOrderStatus.CANCELLED, cancelReason: 'Your business isn’t verified any more' });
    });
  });

  describe('an admin looking after alerts', () => {
    beforeAll(() => setAlert({ approvalRequired: true }).expect(200));
    afterAll(() => setAlert({ approvalRequired: false }).expect(200));

    it('approves each one before it goes out', async () => {
      const shop = await takeaway();
      await Promise.all([customer(), customer(), customer()]);
      const at = ukTime(1, 18);
      const order = await alert(shop, await deal(shop), at);
      expect(order.status).toBe(AddonOrderStatus.PENDING_APPROVAL);
      expect((await call('get', '/admin/overview', 'staff').expect(200)).body.queues).toMatchObject({ alertsWaiting: 1, nextAlertAt: at.toISOString() });
      await service.sendDueAlerts(at);
      expect(await sentTo(order)).toHaveLength(0);

      const approve = (who: keyof typeof people) => call('post', `/admin/addons/orders/${order._id}/approve`, who);
      await approve('owner').expect(403);
      await approve('staff').expect(403);
      expect((await approve('admin').expect(201)).body.status).toBe(AddonOrderStatus.SCHEDULED);
      await approve('admin').expect(400);
      expect((await notes.findOne({ businessId: shop._id, type: 'addon_alert_approved' }).lean())!.body).toMatch(/^It goes out on \w+ \d+ \w+ at 18:00\.$/);
      await service.sendDueAlerts(at);
      expect(await sentTo(order)).toHaveLength(3);
    });

    it('pays back one nobody approved in time, and one an admin stops', async () => {
      const shop = await takeaway();
      await Promise.all([customer(), customer(), customer()]);
      const at = ukTime(1, 13);
      const [late, stopped] = [await alert(shop, await deal(shop), at), await alert(shop, await deal(shop), at)];
      await call('post', `/admin/addons/orders/${stopped._id}/cancel`, 'staff', { reason: 'Not a real deal' }).expect(403);
      await call('post', `/admin/addons/orders/${stopped._id}/cancel`, 'admin', { reason: 'Not a real deal' }).expect(201);
      await service.sendDueAlerts(new Date(at.getTime() + 2 * 3600_000));
      expect(await statusOf(late)).toBe(AddonOrderStatus.PENDING_APPROVAL);
      await expect(service.approve(late._id, new Date(at.getTime() + 4 * 3600_000))).rejects.toThrow(/too late/);
      await service.sendDueAlerts(new Date(at.getTime() + 4 * 3600_000));
      expect(await orders.findById(late._id).lean()).toMatchObject({ status: AddonOrderStatus.CANCELLED, cancelReason: 'We didn’t get to check it in time' });
      expect(await payments.countDocuments({ businessId: shop._id, status: PaymentStatus.REFUNDED })).toBe(2);
      expect([await sentTo(late), await sentTo(stopped)]).toEqual([[], []]);
    });

    it('stops one that is going out: nobody else gets it, and the owner is paid back', async () => {
      const shop = await takeaway();
      await Promise.all(Array.from({ length: 45 }, () => customer()));
      const at = ukTime(1, 18);
      const order = await alert(shop, await deal(shop), at);
      await service.approve(order._id);
      // The admin presses stop while the first people are being sent to
      const claim = deals.claim.bind(deals);
      let sent = 0;
      const spy = jest.spyOn(deals, 'claim').mockImplementation(async (...args) => {
        if (++sent === 5) await call('post', `/admin/addons/orders/${order._id}/cancel`, 'admin', { reason: 'The deal was wrong' }).expect(201);
        return claim(...args);
      });
      await service.sendAlert(order._id, at);
      spy.mockRestore();
      expect(await sentTo(order)).toHaveLength(20);
      const after = await orders.findById(order._id).lean();
      expect(after).toMatchObject({ status: AddonOrderStatus.CANCELLED, sentEmail: 20, cancelReason: 'The deal was wrong' });
      expect(after!.refundedAt).toBeInstanceOf(Date);
      expect(await notes.findOne({ businessId: shop._id, type: 'addon_cancelled' }).lean()).toMatchObject({ title: 'Your quiet-day alert was stopped', body: 'The deal was wrong. We’ve refunded you in full.' });
      await service.sendDueAlerts(new Date(at.getTime() + 10 * 60_000));
      expect(await sentTo(order)).toHaveLength(20);
    });
  });

  describe('what an alert led to', () => {
    it('shows the owner sent, opened, and order and call clicks', async () => {
      const shop = await takeaway();
      const offer = await deal(shop);
      await Promise.all([customer(), customer(), customer()]);
      const at = ukTime(1, 18);
      const order = await alert(shop, offer, at);
      await service.sendAlert(order._id, at);
      const other = await takeaway();
      const event = (eventName: string, sessionId?: string, businessId = String(shop._id), alertId = String(order._id)) =>
        request(http).post('/api/events').set('User-Agent', 'Mozilla/5.0 (Linux; Android 14)').set('X-Forwarded-For', `10.9.0.${++ip % 250}`).send({ eventName, sessionId, businessId, offerId: String(offer._id), metadata: { alertId } }).expect(201);
      // The same visit twice, and one without a visit id
      await event('alert_open', 's-one');
      await event('alert_open', 's-one');
      await event('alert_open');
      await event('order_click', 's-one');
      await event('call_click', 's-one');
      // Another takeaway's page, another alert, and something that isn't a result
      await event('order_click', 's-two', String(other._id));
      await event('order_click', 's-two', String(shop._id), String(new Types.ObjectId()));
      await event('offer_detail_view', 's-one');
      expect(await events.countDocuments({ eventName: 'alert_open' })).toBe(3);

      const page = await call('get', `/businesses/${shop._id}/addons`, 'owner').expect(200);
      expect(page.body.orders).toMatchObject([{ status: 'done', audience: 3, sentEmail: 3, results: { opened: 2, orderClicks: 1, callClicks: 1 } }]);
      const list = await call('get', '/admin/addons/orders', 'admin').query({ kind: 'alert', businessId: String(shop._id) }).expect(200);
      expect(list.body.items).toMatchObject([{ results: { opened: 2, orderClicks: 1, callClicks: 1 } }]);
      expect((await call('get', '/admin/addons/orders', 'admin').query({ kind: 'work', businessId: String(shop._id) }).expect(200)).body.items).toHaveLength(0);
      // Never more people than it was sent to
      await Promise.all(['a', 'b', 'c', 'd'].map((id) => event('alert_open', `s-${id}`)));
      expect((await call('get', `/businesses/${shop._id}/addons`, 'owner').expect(200)).body.orders[0].results.opened).toBe(3);
    });
  });

  describe('a test takeaway', () => {
    it('can book, send and see results while the alert is off sale, without a customer or a payment', async () => {
      const shop = await takeaway();
      const offer = await deal(shop);
      const at = ukTime(1, 18);
      // Customers nearby who agreed: a test is not for them
      await Promise.all([customer(), customer(), customer()]);
      const near = { localDealsPoint: { type: 'Point' as const, coordinates: [-1.57, 53.82] }, localDealsArea: 'LS6', localDealsPerWeek: 2 };
      stripeMode.mockResolvedValue(null);
      await setAlert({ active: false, approvalRequired: true, testBusinessIds: [String(shop._id)] }).expect(200);
      const book = () => call('post', `/businesses/${shop._id}/addons/orders`, 'owner', { productKey: AddonKey.QUIET_DAY_ALERT, offerId: String(offer._id), sendAt: at.toISOString() });
      // Its own people need to say yes too
      expect((await book().expect(400)).body.code).toBe('too_few');
      await users.updateMany({ _id: { $in: [people.owner._id, people.staff._id] } }, { $set: { localDeals: true, ...near } });

      const page = await call('get', `/businesses/${shop._id}/addons`, 'owner').expect(200);
      expect(page.body.products.map((p: { key: string }) => p.key)).toContain(AddonKey.QUIET_DAY_ALERT);
      expect(page.body.alert).toMatchObject({ test: true, enough: true, reach: 2, approval: true, fromHour: 11, untilHour: 21 });
      const res = await book().expect(201);
      expect(res.body.mode).toBe('test');
      const order = { _id: new Types.ObjectId(res.body.orderId as string) };
      expect(await orders.findById(order._id).lean()).toMatchObject({ test: true, status: AddonOrderStatus.PENDING_APPROVAL });
      expect(await payments.countDocuments({ businessId: shop._id })).toBe(0);
      await call('post', `/admin/addons/orders/${order._id}/approve`, 'admin').expect(201);
      await service.sendDueAlerts(at);
      expect(await sentTo(order)).toEqual(['owner@addons.test', 'staff@addons.test']);
      expect((await call('get', `/businesses/${shop._id}/addons`, 'owner').expect(200)).body.orders).toMatchObject([{ status: 'done', test: true, sentEmail: 2, results: { opened: 0, orderClicks: 0, callClicks: 0 } }]);

      // Stopping one refunds nothing, because nothing was paid
      const second = await book().expect(201);
      await call('post', `/admin/addons/orders/${second.body.orderId}/cancel`, 'admin', { reason: 'Only trying it' }).expect(201);
      expect((await orders.findById(second.body.orderId).lean())!.refundDueAt).toBeUndefined();
      expect((await notes.findOne({ businessId: shop._id, type: 'addon_cancelled' }).lean())!.body).toBe('Only trying it. It was a test, so nothing was charged.');

      // Nobody else can
      const other = await takeaway();
      await call('post', `/businesses/${other._id}/addons/orders`, 'owner', { productKey: AddonKey.QUIET_DAY_ALERT, offerId: String((await deal(other))._id), sendAt: at.toISOString() }).expect(400);
      stripeMode.mockResolvedValue('live');
      await setAlert({ active: true, approvalRequired: false, testBusinessIds: [] }).expect(200);
      await users.updateMany({ _id: { $in: [people.owner._id, people.staff._id] } }, { $set: { localDeals: false } });
    });
  });

  describe('paying', () => {
    const session = (order: { _id: Types.ObjectId }, id: string) => ({ id, metadata: { type: 'addon', orderId: String(order._id) }, amount_total: 5880, total_details: { amount_tax: 980 } }) as unknown as Stripe.Checkout.Session;
    const unpaid = (shop: { _id: Types.ObjectId }) => orders.create({ businessId: shop._id, productKey: AddonKey.DONE_FOR_YOU, kind: 'service', name: 'Done-for-you setup', price: 49 });

    it('starts work when Stripe says it was paid, once, even after the unpaid order was let go', async () => {
      const shop = await takeaway();
      const order = await unpaid(shop);
      await orders.collection.updateOne({ _id: order._id }, { $set: { createdAt: new Date(Date.now() - 3 * 3600_000) } });
      await service.releaseUnpaid();
      expect(await statusOf(order)).toBe(AddonOrderStatus.CANCELLED);
      await service.paid(session(order, 'cs_1'));
      await service.paid(session(order, 'cs_1'));
      expect(await statusOf(order)).toBe(AddonOrderStatus.NEW);
      expect(await payments.find({ businessId: shop._id }).lean()).toMatchObject([{ kind: 'addon', amount: 49, total: 58.8 }]);

      // Cancelled and paid back: a repeat of the same event doesn't bring it back
      await call('post', `/admin/addons/orders/${order._id}/cancel`, 'admin', { reason: 'You asked us to stop' }).expect(201);
      await service.paid(session(order, 'cs_1'));
      expect(await statusOf(order)).toBe(AddonOrderStatus.CANCELLED);
    });

    it('tries a refund again when it fails', async () => {
      const shop = await takeaway();
      const order = await unpaid(shop);
      await service.paid(session(order, 'cs_2'));
      const { paymentId } = await orders.findById(order._id).orFail();
      await payments.updateOne({ _id: paymentId }, { $set: { status: PaymentStatus.OPEN } });
      await service.cancel(order._id, 'Sorry, we can’t do this one');
      expect((await orders.findById(order._id).lean())!.refundedAt).toBeUndefined();
      expect((await notes.findOne({ businessId: shop._id, type: 'addon_stage', title: /cancelled$/ }).lean())!.body).toMatch(/We’re refunding you in full/);
      await payments.updateOne({ _id: paymentId }, { $set: { status: PaymentStatus.PAID } });
      await service.retryRefunds();
      expect((await orders.findById(order._id).lean())!.refundedAt).toBeUndefined();
      await service.retryRefunds(new Date(Date.now() + 2 * 3600_000));
      expect((await orders.findById(order._id).lean())!.refundedAt).toBeInstanceOf(Date);
      expect((await payments.findById(paymentId).lean())!.status).toBe(PaymentStatus.REFUNDED);
    });
  });

  describe('work the team does', () => {
    const form = { productKey: AddonKey.DONE_FOR_YOU, menuUrl: 'video.example/menu', offersWanted: '2 for 1 on Tuesdays', deliveryAddress: '1 High Street, Leeds, LS6 1AA', contactPhone: '07400 123456' };
    beforeAll(() => products.updateOne({ key: AddonKey.DONE_FOR_YOU }, { $set: { active: true } }));

    it('goes through the queue, and the owner hears when it is ready', async () => {
      const shop = await takeaway();
      const res = await call('post', `/businesses/${shop._id}/addons/orders`, 'owner', { ...form, brief: 'Menu is on the wall' }).expect(201);
      await call('post', `/businesses/${shop._id}/addons/orders`, 'owner', form).expect(409);
      await call('post', `/addon-orders/${res.body.orderId}/cancel`, 'owner').expect(400);
      expect((await call('get', '/admin/overview', 'staff').expect(200)).body.queues.addonsWaiting).toBeGreaterThan(0);

      const queue = await call('get', '/admin/addons/orders', 'staff').query({ status: 'new', businessId: String(shop._id) }).expect(200);
      expect(queue.body.items).toMatchObject([{ name: 'Done-for-you setup', brief: 'Menu is on the wall', contactPhone: '07400 123456', businessId: { name: shop.name } }]);
      await call('patch', `/admin/addons/orders/${res.body.orderId}`, 'staff', { status: 'in_progress', staffNote: 'Rang them' }).expect(200);
      await call('patch', `/admin/addons/orders/${res.body.orderId}`, 'staff', { status: 'done', resultUrl: 'https://files.example/menu' }).expect(200);
      expect((await notes.find({ businessId: shop._id, type: 'addon_stage' }).sort({ createdAt: 1 }).lean()).map((n) => n.title)).toEqual(['we’ve got your order', 'we’re working on it', 'all done'].map((stage) => `Done-for-you setup: ${stage}`));

      const page = await call('get', `/businesses/${shop._id}/addons`, 'owner').expect(200);
      expect(page.body.orders).toMatchObject([{ status: 'done', resultUrl: 'https://files.example/menu' }]);
      expect(JSON.stringify(page.body)).not.toContain('Rang them');
      await call('post', `/admin/addons/orders/${res.body.orderId}/cancel`, 'admin', { reason: 'Too late' }).expect(400);
    });

    it('is only cancelled and refunded by a super admin', async () => {
      const shop = await takeaway();
      const res = await call('post', `/businesses/${shop._id}/addons/orders`, 'owner', form).expect(201);
      await call('post', `/admin/addons/orders/${res.body.orderId}/cancel`, 'staff', { reason: 'They changed their mind' }).expect(403);
      const cancelled = await call('post', `/admin/addons/orders/${res.body.orderId}/cancel`, 'admin', { reason: 'They changed their mind' }).expect(201);
      expect(cancelled.body).toMatchObject({ status: 'cancelled', cancelReason: 'They changed their mind' });
      expect(cancelled.body.refundedAt).toBeTruthy();
    });

    it('is never priced at or below what it costs us', async () => {
      const video = `/admin/addons/products/${AddonKey.PROMO_VIDEO}`;
      await call('patch', video, 'admin', { cost: 40, price: 79 }).expect(200);
      expect((await call('patch', video, 'admin', { price: 40 }).expect(400)).body.code).toBe('below_cost');
      await call('patch', video, 'admin', { cost: 90 }).expect(400);
      await call('patch', video, 'staff', { price: 99 }).expect(403);
      expect((await call('patch', video, 'admin', { cost: null, price: 40 }).expect(200)).body).not.toHaveProperty('cost');
      await call('patch', video, 'admin', { price: 79 }).expect(200);
    });
  });

  describe('Foodbell, for takeaways customers can’t order from online', () => {
    const fetched = (result: number | Error) => async () => {
      if (result instanceof Error) throw result;
      return { status: result } as never;
    };
    const product = (values: object) => call('patch', `/admin/addons/products/${AddonKey.ORDERING_WEBSITE}`, 'admin', values);
    const offered = async (shop: { _id: Types.ObjectId }) => (await call('get', `/businesses/${shop._id}/addons/foodbell`, 'owner').expect(200)).body.offer;
    const details = { productKey: AddonKey.ORDERING_WEBSITE, takeawayName: 'Quiet  Curry House', contactName: 'Sam Owner', contactPhone: '07400 123456', agreed: true, place: 'home' };
    const ask = (shop: { _id: Types.ObjectId }, body: object = {}) => call('post', `/businesses/${shop._id}/addons/orders`, 'owner', { ...details, ...body });
    const leadEmails = () => emails.find({ template: 'foodbell_lead' }).sort({ createdAt: 1 }).lean();

    it('goes on sale once we know where leads go, and the setup fee and trial', async () => {
      const shop = await takeaway();
      expect(await offered(shop)).toBeNull();
      await ask(shop).expect(400);
      expect((await product({ active: true }).expect(400)).body.code).toBe('lead_details_needed');
      expect((await product({ active: true, leadEmail: 'leads@foodbell.test' }).expect(400)).body.code).toBe('lead_details_needed');
      await product({ leadEmail: 'not an address' }).expect(400);

      // A test takeaway can try it before that; without an address, its lead only goes to the admin's queue
      await product({ testBusinessIds: [String(shop._id)] }).expect(200);
      expect(await offered(shop)).toMatchObject({ reason: 'no_link', test: true });
      const tried = await ask(shop).expect(201);
      expect(await orders.findById(tried.body.orderId).lean()).toMatchObject({ test: true, status: 'new', lead: { emailResult: 'no_address' } });
      expect(await leadEmails()).toHaveLength(0);
      await product({ leadEmail: 'leads@foodbell.test' }).expect(200);
      await call('post', `/admin/addons/orders/${tried.body.orderId}/send-lead`, 'staff').expect(201);
      expect((await leadEmails()).map((e) => [e.to, e.subject])).toEqual([['leads@foodbell.test', 'Test: Foodbell lead: Quiet Curry House']]);

      await product({ active: true, setupTerms: 'No setup fee. The first month is free.', testBusinessIds: [] }).expect(200);
      expect((await product({ leadEmail: '' }).expect(400)).body.code).toBe('lead_details_needed');
    });

    it('is offered where there is no order link or a problem with it, and never to Foodbell partners', async () => {
      const [none, elsewhere, invalid, own, known] = await Promise.all([
        takeaway({ verificationLevel: VerificationLevel.CLAIM_PENDING }),
        takeaway({ orderUrl: 'https://somewhere.example/menu' }),
        takeaway({ orderUrl: 'http://' }),
        takeaway({ website: 'https://quiet.example', orderUrl: 'https://order.quiet.example/' }),
        takeaway({ orderUrl: 'https://www.foodhub.co.uk/leeds/quiet' }),
      ]);
      expect(await offered(none)).toMatchObject({ reason: 'no_link', card: true, price: { amount: 45 }, per: 'month', setupTerms: 'No setup fee. The first month is free.' });
      expect(await offered(elsewhere)).toMatchObject({ reason: 'mismatch', url: 'https://somewhere.example/menu' });
      expect(await offered(invalid)).toMatchObject({ reason: 'invalid' });
      const flagged = await call('get', '/admin/businesses?flag=order_link', 'admin').expect(200);
      expect(flagged.body.items.map((b: { _id: string }) => b._id).sort()).toEqual([String(elsewhere._id), String(invalid._id)].sort());

      const partner = await takeaway({ isFoodbellClient: true });
      const partnerWithProblem = await takeaway({ isFoodbellClient: true, orderUrl: 'https://somewhere.example/menu' });
      const connected = await takeaway({ foodbell: { storeId: 's1', status: 'connected' } } as Partial<Business>);
      const closed = await takeaway({ status: BusinessStatus.CLOSED });
      for (const shop of [own, known, partner, partnerWithProblem, connected, closed]) {
        expect(await offered(shop)).toBeNull();
        expect((await call('get', `/businesses/${shop._id}/addons`, 'owner').expect(200)).body.foodbell).toBeNull();
        await ask(shop).expect(400);
      }
      // A verified takeaway's new link waits for a moderator: they have one now
      const added = await takeaway();
      await call('patch', `/businesses/${added._id}`, 'owner', { orderUrl: 'https://www.foodhub.co.uk/leeds/added' }).expect(200);
      expect((await businesses.findById(added._id).lean())!.orderUrl).toBeUndefined();
      expect(await offered(added)).toBeNull();
      // Owners only
      await call('get', `/businesses/${none._id}/addons/foodbell`, 'helper').expect(403);
      await call('get', `/businesses/${none._id}/addons/foodbell`, 'stranger').expect(403);
    });

    it('sends the details the owner checked to the Foodbell team, once they agree to be contacted', async () => {
      const shop = await takeaway({ address: '12 High Street' });
      await ask(shop, { agreed: false }).expect(400);
      await ask(shop, { agreed: undefined }).expect(400);
      await ask(shop, { contactName: ' ' }).expect(400);
      await ask(shop, { takeawayName: undefined }).expect(400);
      await ask(shop, { contactPhone: '' }).expect(400);
      await ask(shop, { contactPhone: '12345' }).expect(400);
      await ask(shop, { place: 'elsewhere' }).expect(400);
      const before = (await leadEmails()).length;

      const { agreement } = await offered(shop);
      const res = await ask(shop).expect(201);
      expect(res.body.mode).toBe('enquiry');
      expect(await payments.countDocuments({ businessId: shop._id })).toBe(0);
      const lead = (await leadEmails())[before];
      expect(lead).toMatchObject({ to: 'leads@foodbell.test', subject: 'Foodbell lead: Quiet Curry House' });
      for (const line of ['Sam Owner asked about a Foodbell ordering website, and agreed to be contacted', 'Takeaway: Quiet Curry House', 'Name: Sam Owner', 'Phone: 07400 123456', `as: ${shop.name}, 12 High Street, Leeds, ${shop.postcode}`, 'they have no order link', `/takeaway/${shop.slug}`]) {
        expect(lead.body).toContain(line);
      }

      const queue = await call('get', `/admin/addons/orders?kind=work&businessId=${shop._id}`, 'staff').expect(200);
      expect(queue.body.items).toMatchObject([{ status: 'new', contactPhone: '07400 123456', lead: { takeaway: 'Quiet Curry House', name: 'Sam Owner', wording: agreement, place: 'home', reason: 'no_link', emailedTo: 'leads@foodbell.test', emailResult: 'logged' } }]);

      // Asked already: nothing more to show until we have finished with it, and then not for a month
      expect(await offered(shop)).toBeNull();
      await ask(shop).expect(409);
      const page = await call('get', `/businesses/${shop._id}/addons`, 'owner').expect(200);
      expect(page.body.orders).toMatchObject([{ status: 'new', contactPhone: '07400 123456' }]);
      expect(JSON.stringify(page.body)).not.toContain('leads@foodbell.test');
      await call('patch', `/admin/addons/orders/${res.body.orderId}`, 'staff', { status: 'done' }).expect(200);
      // Closed without a website: nothing is ready for the owner
      expect(await notes.countDocuments({ businessId: shop._id, type: 'addon_done' })).toBe(0);
      expect(await offered(shop)).toMatchObject({ card: false });
      await orders.updateOne({ _id: res.body.orderId }, { $set: { finishedAt: new Date(Date.now() - 31 * DAY) } });
      expect(await offered(shop)).toMatchObject({ card: true });
      await call('post', `/admin/addons/orders/${res.body.orderId}/send-lead`, 'staff').expect(400);
    });

    it('tells the Foodbell team when the owner takes it back', async () => {
      const shop = await takeaway();
      const res = await ask(shop, { takeawayName: shop.name }).expect(201);
      await call('post', `/addon-orders/${res.body.orderId}/cancel`, 'stranger').expect(403);
      await call('post', `/addon-orders/${res.body.orderId}/cancel`, 'owner').expect(201);
      expect((await leadEmails()).at(-1)).toMatchObject({ to: 'leads@foodbell.test', subject: `Foodbell lead cancelled: ${shop.name}` });
      expect(await offered(shop)).toMatchObject({ card: false });
    });

    it('puts the card away for 30 days when the owner dismisses it', async () => {
      const [shop, other] = [await takeaway(), await takeaway()];
      const dismiss = (who: keyof typeof people) => call('post', `/businesses/${shop._id}/addons/foodbell/dismiss`, who);
      await dismiss('helper').expect(403);
      await dismiss('owner').expect(201);
      expect(await offered(shop)).toMatchObject({ reason: 'no_link', card: false });
      expect(await offered(other)).toMatchObject({ card: true });
      const daysAgo = (days: number) => businesses.updateOne({ _id: shop._id }, { $set: { foodbellDismissedAt: new Date(Date.now() - days * DAY) } });
      await daysAgo(29.9);
      expect(await offered(shop)).toMatchObject({ card: false });
      await daysAgo(30.1);
      expect(await offered(shop)).toMatchObject({ card: true });
      // Never on the public page
      const listing = await request(http).get(`/api/businesses/${shop.slug}`).expect(200);
      expect(JSON.stringify(listing.body)).not.toContain('foodbellDismissedAt');
    });

    it('counts views, clicks and leads by place, and tests apart', async () => {
      await events.deleteMany({ eventName: /^foodbell_/ });
      await orders.deleteMany({ productKey: AddonKey.ORDERING_WEBSITE });
      const [one, two] = [await takeaway(), await takeaway()];
      const saw = (eventName: string, shop: { _id: Types.ObjectId }, metadata: object) =>
        request(http).post('/api/events').set('User-Agent', 'Mozilla/5.0 (Linux; Android 14)').set('X-Forwarded-For', `10.9.1.${++ip % 250}`).send({ eventName, businessId: String(shop._id), metadata }).expect(201);
      await saw('foodbell_view', one, { place: 'home' });
      await saw('foodbell_view', one, { place: 'home' });
      await saw('foodbell_view', two, { place: 'home' });
      await saw('foodbell_view', one, { place: 'profile' });
      await saw('foodbell_click', one, { place: 'home' });
      await saw('foodbell_view', two, { place: 'home', test: true });
      await saw('foodbell_view', two, { place: 'nowhere' });
      await ask(one).expect(201);

      const stats = await call('get', '/admin/addons/foodbell?days=7', 'staff').expect(200);
      const none = { total: 0, takeaways: 0 };
      expect(stats.body).toMatchObject({ onSale: true, leadEmail: 'leads@foodbell.test', all: { views: { total: 4, takeaways: 2 }, clicks: { total: 1, takeaways: 1 }, leads: { total: 1, takeaways: 1 } }, tests: { views: { total: 1 }, clicks: none, leads: none } });
      expect(stats.body.places).toEqual([
        { place: 'home', views: { total: 3, takeaways: 2 }, clicks: { total: 1, takeaways: 1 }, leads: { total: 1, takeaways: 1 } },
        { place: 'profile', views: { total: 1, takeaways: 1 }, clicks: none, leads: none },
        { place: 'offer_posted', views: none, clicks: none, leads: none },
        { place: 'addons', views: none, clicks: none, leads: none },
      ]);
      await call('get', '/admin/addons/foodbell', 'owner').expect(403);
    });

    it('was on sale before it had a form: it goes off sale once, and keeps what an admin wrote', async () => {
      const before = await products.findOne({ key: AddonKey.ORDERING_WEBSITE }).lean();
      const first = { active: true, description: 'A Foodbell website for your takeaway, where customers order from you. Your menu and deals show on TruOffers too.' };
      await products.updateOne({ key: AddonKey.ORDERING_WEBSITE }, { $set: first, $unset: { testBusinessIds: 1 } });
      await service.onModuleInit();
      expect(await products.findOne({ key: AddonKey.ORDERING_WEBSITE }).lean()).toMatchObject({ active: false, testBusinessIds: [], description: before!.description });
      await products.updateOne({ key: AddonKey.ORDERING_WEBSITE }, { $set: { active: true, description: 'Our own words' } });
      await service.onModuleInit();
      expect(await products.findOne({ key: AddonKey.ORDERING_WEBSITE }).lean()).toMatchObject({ active: true, description: 'Our own words' });
    });

    it('is offered once a link has been broken on two days, and the owner is told once', async () => {
      await businesses.updateMany({}, { $unset: { orderUrl: 1 } });
      const broken = await takeaway({ website: 'https://gone.example', orderUrl: 'https://gone.example/order' });
      const blocked = await takeaway({ website: 'https://blocks-robots.example', orderUrl: 'https://blocks-robots.example/' });
      const marketplace = await takeaway({ orderUrl: 'https://www.just-eat.co.uk/x' });
      const answers: Record<string, number | Error> = {
        'https://gone.example/order': 404,
        'https://blocks-robots.example/': 403,
        'https://www.just-eat.co.uk/x': new FetchDeniedError('never_crawl', 'never'),
      };
      const fetcher = (links as unknown as { fetcher: SafeFetchService }).fetcher;
      jest.spyOn(fetcher, 'fetch').mockImplementation((url: string) => fetched(answers[url])());
      const reason = async (shop: { _id: Types.ObjectId }) => (await offered(shop))?.reason ?? null;

      const start = Date.now();
      expect(await links.run(new Date(start))).toEqual({ checked: 3, broken: 0 });
      expect(await reason(broken)).toBeNull();
      // Not again the same day
      expect((await links.run(new Date(start + 3600_000))).checked).toBe(0);
      expect(await links.run(new Date(start + 1.1 * DAY))).toEqual({ checked: 1, broken: 1 });
      expect(await links.run(new Date(start + 2.2 * DAY))).toEqual({ checked: 1, broken: 1 });
      expect(await offered(broken)).toMatchObject({ reason: 'broken', url: 'https://gone.example/order' });
      // The admin's flag has it too
      const flagged = await call('get', '/admin/businesses?flag=order_link', 'admin').expect(200);
      expect(flagged.body.items).toMatchObject([{ _id: String(broken._id), orderLinkProblem: 'broken' }]);
      expect(await notes.countDocuments({ userId: people.owner._id, businessId: broken._id, type: 'order_link_broken' })).toBe(1);
      expect([await reason(blocked), await reason(marketplace)]).toEqual([null, null]);
      // Never on the public page
      const listing = await request(http).get(`/api/businesses/${broken.slug}`).expect(200);
      expect(JSON.stringify(listing.body)).not.toContain('orderLinkCheck');

      // Mended
      answers['https://gone.example/order'] = 200;
      await links.run(new Date(start + 3.3 * DAY));
      expect(await reason(broken)).toBeNull();

      // Our own connection down: nobody's link is blamed
      const offline = new FetchFailedError('dns', 'no answer', true);
      for (const url of Object.keys(answers)) answers[url] = offline;
      expect(await links.run(new Date(start + 30 * DAY))).toEqual({ checked: 0, broken: 0 });
    });
  });
});
