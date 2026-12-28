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
import { deriveBusinessIdentity } from '../../src/common/business-identity';
import { BusinessMemberRole, BusinessStatus, DiscountType, OfferStatus, PaymentStatus, RedemptionType, Role, VerificationLevel } from '../../src/common/enums';
import { MVP_PLANS } from '../../src/seed/mvp-defaults';
import { AddonKey, AddonOrder, AddonOrderStatus } from '../../src/schemas/addon.schema';
import { Business } from '../../src/schemas/business.schema';
import { EmailLog } from '../../src/schemas/email.schema';
import { Notification } from '../../src/schemas/notification.schema';
import { Offer } from '../../src/schemas/offer.schema';
import { Payment } from '../../src/schemas/payment.schema';
import { Plan } from '../../src/schemas/plan.schema';
import { User } from '../../src/schemas/user.schema';
import { FetchDeniedError, FetchFailedError } from '../../src/scraper/safety/errors';
import { SafeFetchService } from '../../src/scraper/safety/safe-fetch.service';

const LEEDS = [-1.5734, 53.8188];
const DAY = 24 * 3600_000;
/** A UK time some days from now. */
const ukTime = (days: number, hour: number) => DateTime.now().setZone('Europe/London').plus({ days }).set({ hour, minute: 0, second: 0, millisecond: 0 }).toJSDate();

/**
 * Add-ons: a quiet-day alert only reaches people nearby who turned on local deals, at most twice a week each, and is
 * refunded when it can't go out; work the team does goes through a queue; the Foodbell website is offered to takeaways
 * without an ordering link that works.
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
      ...extra,
    });
  };
  const alert = async (business: { _id: Types.ObjectId }, offer: { _id: Types.ObjectId }, sendAt: Date) => {
    const res = await call('post', `/businesses/${business._id}/addons/orders`, 'owner', { productKey: AddonKey.QUIET_DAY_ALERT, offerId: String(offer._id), sendAt: sendAt.toISOString() }).expect(201);
    return orders.findById(res.body.orderId).orFail();
  };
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
    // Three people are enough here
    await call('patch', `/admin/addons/products/${AddonKey.QUIET_DAY_ALERT}`, 'admin', { minReach: 3 }).expect(200);
  });

  beforeEach(async () => {
    await users.deleteMany({ email: /@example\.test$/ });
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

      const on = await call('patch', '/users/me', 'stranger', { localDeals: true, postcode: 'LS6 1AA' }).expect(200);
      expect(on.body.localDeals).toBe(true);
      const user = await users.findById(id).lean();
      expect(user!.localDealsPoint!.coordinates).toEqual([-1.57, 53.82]);
      expect(user!.localDealsConsentAt).toBeInstanceOf(Date);
      // Marketing emails are a separate choice
      expect(user!.marketingEmails).toBe(false);

      await call('patch', '/users/me', 'stranger', { postcode: 'M14 5TQ' }).expect(200);
      expect((await users.findById(id).lean())!.localDealsPoint!.coordinates).toEqual([-2.23, 53.45]);
      // Taking the postcode off turns it off
      expect((await call('patch', '/users/me', 'stranger', { postcode: '' }).expect(200)).body.localDeals).toBe(false);
      expect((await users.findById(id).lean())!.localDealsPoint).toBeUndefined();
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
      await call('patch', `/admin/addons/products/${AddonKey.PROMO_VIDEO}`, 'admin', { cost: 12.5 }).expect(200);
      const page = await call('get', `/businesses/${shop._id}/addons`, 'owner').expect(200);
      expect(page.body.products.map((p: { key: string }) => p.key)).toEqual(expect.arrayContaining([AddonKey.QUIET_DAY_ALERT, AddonKey.PROMO_VIDEO]));
      expect(JSON.stringify(page.body)).not.toContain('"cost"');
      expect(page.body.products.find((p: { key: string }) => p.key === AddonKey.QUIET_DAY_ALERT).price).toMatchObject({ amount: 4.99, vat: 1, total: 5.99 });
      await call('get', `/businesses/${shop._id}/addons`, 'helper').expect(403);
      await call('get', `/businesses/${shop._id}/addons`, 'stranger').expect(403);
      await call('get', '/admin/addons/products', 'staff').expect(403);

      const unverified = await takeaway({ verificationLevel: VerificationLevel.CLAIM_PENDING });
      const res = await call('post', `/businesses/${unverified._id}/addons/orders`, 'owner', { productKey: AddonKey.DONE_FOR_YOU }).expect(403);
      expect(res.body.code).toBe('not_verified');
    });

    it('says how many people it could reach, but not a number small enough to single people out', async () => {
      const shop = await takeaway();
      await Promise.all([customer(), customer()]);
      const few = await call('get', `/businesses/${shop._id}/addons/reach`, 'owner').query({ sendAt: ukTime(1, 18).toISOString() }).expect(200);
      expect(few.body).toMatchObject({ enough: false, reach: null, minReach: 3, radiusMiles: 4 });
      const offer = await deal(shop);
      const refused = await call('post', `/businesses/${shop._id}/addons/orders`, 'owner', { productKey: AddonKey.QUIET_DAY_ALERT, offerId: String(offer._id), sendAt: ukTime(1, 18).toISOString() }).expect(400);
      expect(refused.body.code).toBe('too_few');
      expect(await payments.countDocuments({ businessId: shop._id })).toBe(0);

      await customer();
      const enough = await call('get', `/businesses/${shop._id}/addons/reach`, 'owner').query({ sendAt: ukTime(1, 18).toISOString() }).expect(200);
      expect(enough.body).toMatchObject({ enough: true, reach: 3 });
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
      expect(email!.body).toContain('you turned on local deals');
      expect(email!.body).toMatch(/unsubscribe\?u=\w+&c=deals&s=/);
      expect(await notes.findOne({ businessId: shop._id, type: 'addon_alert_sent' }).lean()).toMatchObject({ title: 'Your quiet-day alert reached 3 people nearby' });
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
      expect((await book(ukTime(1, 23)).expect(400)).body.code).toBe('quiet_hours');
      expect((await book(ukTime(1, 8)).expect(400)).body.code).toBe('quiet_hours');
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
      expect((await notes.findOne({ businessId: shop._id, type: 'addon_cancelled' }).lean())!.body).toMatch(/We’re refunding you in full/);
      await payments.updateOne({ _id: paymentId }, { $set: { status: PaymentStatus.PAID } });
      await service.retryRefunds();
      expect((await orders.findById(order._id).lean())!.refundedAt).toBeUndefined();
      await service.retryRefunds(new Date(Date.now() + 2 * 3600_000));
      expect((await orders.findById(order._id).lean())!.refundedAt).toBeInstanceOf(Date);
      expect((await payments.findById(paymentId).lean())!.status).toBe(PaymentStatus.REFUNDED);
    });
  });

  describe('work the team does', () => {
    it('goes through the queue, and the owner hears when it is ready', async () => {
      const shop = await takeaway();
      const res = await call('post', `/businesses/${shop._id}/addons/orders`, 'owner', { productKey: AddonKey.DONE_FOR_YOU, brief: 'Menu is on the wall', contactPhone: '07400 123456' }).expect(201);
      await call('post', `/businesses/${shop._id}/addons/orders`, 'owner', { productKey: AddonKey.DONE_FOR_YOU }).expect(409);
      await call('post', `/addon-orders/${res.body.orderId}/cancel`, 'owner').expect(400);
      expect((await call('get', '/admin/overview', 'staff').expect(200)).body.queues.addonsWaiting).toBeGreaterThan(0);

      const queue = await call('get', '/admin/addons/orders', 'staff').query({ status: 'new', businessId: String(shop._id) }).expect(200);
      expect(queue.body.items).toMatchObject([{ name: 'Done-for-you setup', brief: 'Menu is on the wall', contactPhone: '07400 123456', businessId: { name: shop.name } }]);
      await call('patch', `/admin/addons/orders/${res.body.orderId}`, 'staff', { status: 'in_progress', staffNote: 'Rang them' }).expect(200);
      await call('patch', `/admin/addons/orders/${res.body.orderId}`, 'staff', { status: 'done', resultUrl: 'https://files.example/menu' }).expect(200);
      expect(await notes.findOne({ businessId: shop._id, type: 'addon_done' }).lean()).toMatchObject({ title: 'Ready: Done-for-you setup' });

      const page = await call('get', `/businesses/${shop._id}/addons`, 'owner').expect(200);
      expect(page.body.orders).toMatchObject([{ status: 'done', resultUrl: 'https://files.example/menu' }]);
      expect(JSON.stringify(page.body)).not.toContain('Rang them');
      await call('post', `/admin/addons/orders/${res.body.orderId}/cancel`, 'admin', { reason: 'Too late' }).expect(400);
    });

    it('is only cancelled and refunded by a super admin', async () => {
      const shop = await takeaway();
      const res = await call('post', `/businesses/${shop._id}/addons/orders`, 'owner', { productKey: AddonKey.SOCIAL_POST }).expect(201);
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

  describe('the ordering website', () => {
    const fetched = (result: number | Error) => async () => {
      if (result instanceof Error) throw result;
      return { status: result } as never;
    };

    it('is offered to a takeaway without an ordering link, and asked for without paying', async () => {
      const shop = await takeaway({ verificationLevel: VerificationLevel.CLAIM_PENDING });
      const offered = await call('get', `/businesses/${shop._id}/addons/ordering-website`, 'helper').expect(200);
      expect(offered.body).toMatchObject({ reason: 'no_link', per: 'month', price: { amount: 45 } });
      const res = await call('post', `/businesses/${shop._id}/addons/orders`, 'owner', { productKey: AddonKey.ORDERING_WEBSITE, contactPhone: '0113 496 0001' }).expect(201);
      expect(res.body.mode).toBe('enquiry');
      expect(await payments.countDocuments({ businessId: shop._id })).toBe(0);
      // Already asked
      expect((await call('get', `/businesses/${shop._id}/addons/ordering-website`, 'owner').expect(200)).body.reason).toBeNull();
      await call('post', `/addon-orders/${res.body.orderId}/cancel`, 'stranger').expect(403);
      await call('post', `/addon-orders/${res.body.orderId}/cancel`, 'owner').expect(201);
    });

    it('is not offered to Foodbell customers, or where the link works', async () => {
      const foodbell = await takeaway({ isFoodbellClient: true });
      const working = await takeaway({ orderUrl: 'https://order.example/' });
      for (const shop of [foodbell, working]) {
        const page = await call('get', `/businesses/${shop._id}/addons`, 'owner').expect(200);
        expect(page.body.ordering).toBeNull();
        expect(page.body.products.map((p: { key: string }) => p.key)).not.toContain(AddonKey.ORDERING_WEBSITE);
        await call('post', `/businesses/${shop._id}/addons/orders`, 'owner', { productKey: AddonKey.ORDERING_WEBSITE }).expect(400);
      }
    });

    it('is offered once a link has been broken on two days, and the owner is told once', async () => {
      await businesses.updateMany({}, { $unset: { orderUrl: 1 } });
      const [broken, blocked, marketplace] = [await takeaway({ orderUrl: 'https://gone.example/order' }), await takeaway({ orderUrl: 'https://blocks-robots.example/' }), await takeaway({ orderUrl: 'https://www.just-eat.co.uk/x' })];
      const answers: Record<string, number | Error> = {
        'https://gone.example/order': 404,
        'https://blocks-robots.example/': 403,
        'https://www.just-eat.co.uk/x': new FetchDeniedError('never_crawl', 'never'),
      };
      const fetcher = (links as unknown as { fetcher: SafeFetchService }).fetcher;
      jest.spyOn(fetcher, 'fetch').mockImplementation((url: string) => fetched(answers[url])());
      const reason = async (shop: { _id: Types.ObjectId }) => (await call('get', `/businesses/${shop._id}/addons/ordering-website`, 'owner').expect(200)).body.reason;

      const start = Date.now();
      expect(await links.run(new Date(start))).toEqual({ checked: 3, broken: 0 });
      expect(await reason(broken)).toBeNull();
      // Not again the same day
      expect((await links.run(new Date(start + 3600_000))).checked).toBe(0);
      expect(await links.run(new Date(start + 1.1 * DAY))).toEqual({ checked: 1, broken: 1 });
      expect(await links.run(new Date(start + 2.2 * DAY))).toEqual({ checked: 1, broken: 1 });
      expect(await reason(broken)).toBe('broken_link');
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
