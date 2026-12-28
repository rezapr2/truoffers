import { JwtService } from '@nestjs/jwt';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Connection, Model, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { deriveBusinessIdentity } from '../../src/common/business-identity';
import { BusinessMemberRole, BusinessStatus, ClaimKind, ClaimStatus, OfferStatus, Role, VerificationLevel } from '../../src/common/enums';
import { FoodbellService } from '../../src/foodbell/foodbell.service';
import { signRequest } from '../../src/foodbell/foodbell.signature';
import { SettingsService } from '../../src/platform/settings.service';
import { MVP_PLANS } from '../../src/seed/mvp-defaults';
import { AdminAuditLog } from '../../src/schemas/admin-audit-log.schema';
import { Business } from '../../src/schemas/business.schema';
import { Claim } from '../../src/schemas/claim.schema';
import { Notification } from '../../src/schemas/notification.schema';
import { Offer } from '../../src/schemas/offer.schema';
import { Plan } from '../../src/schemas/plan.schema';
import { User } from '../../src/schemas/user.schema';
import { CODE, deal, FakeStore, fakeFoodbell, SECRET, snapshot } from '../helpers/foodbell';

/**
 * Takeaways that already run on Foodbell: one code to the number Foodbell has on file completes the verification, with
 * no moderator, and their Foodbell deals go live on any plan. Everything here is on the Free plan.
 */
describe('Verification for Foodbell customers', () => {
  let app: NestExpressApplication;
  let http: Server;
  let fake: ReturnType<typeof fakeFoodbell>;
  let users: Model<User>;
  let businesses: Model<Business>;
  let claims: Model<Claim>;
  let offers: Model<Offer>;
  let audit: Model<AdminAuditLog>;
  let jwt: JwtService;

  let ip = 0;
  const call = (method: 'get' | 'post', path: string, body?: object, token?: string) => {
    const req = request(http)[method](`/api${path}`).set('X-Forwarded-For', `10.2.${Math.floor(++ip / 250)}.${ip % 250}`);
    if (token) req.set('Authorization', `Bearer ${token}`);
    return body ? req.send(body) : req;
  };
  const waitFor = async (check: () => Promise<boolean>) => {
    for (let i = 0; i < 80; i++) {
      if (await check()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('timed out');
  };

  let n = 0;
  /** A takeaway with its own postcode, shop line and owner's mobile, on Foodbell, and optionally listed here. */
  async function takeaway(name: string, options: { store?: Partial<FakeStore>; listed?: boolean; business?: Record<string, unknown> } = {}) {
    n++;
    const id = String(n).padStart(2, '0');
    const slug = name.toLowerCase().replace(/[^a-z]+/g, '-');
    const store: FakeStore = {
      id: `6ac0000000000000000001${id}`,
      name,
      postcode: `LS7 ${n % 10}A${String.fromCharCode(65 + Math.floor(n / 10))}`,
      phone: `0113 496 02${id}`,
      domain: `${slug}.foodbell.co.uk`,
      verified: true,
      verificationPhone: `07911 1234${id}`,
      ownerName: `Owner ${id}`,
      ownerEmail: `owner${id}@${slug}.test`,
      deals: [deal(`${id}-a`)],
      ...options.store,
    };
    fake.state.stores.push(store);
    const details = { name, postcode: store.postcode, phone: `0113 496 02${id}` };
    const business = options.listed === false ? null : await businesses.create({ slug, town: 'Leeds', ...details, ...deriveBusinessIdentity(details), ...options.business });
    return { store, business: business!, mobile: `+4479111234${id}` };
  }
  async function person(role = Role.CUSTOMER) {
    const _id = new Types.ObjectId();
    const email = `p${String(_id)}@verify.test`;
    await users.insertMany([{ _id, name: 'Pat Person', email, role, emailVerifiedAt: new Date(), passwordHash: 'x' }]);
    return { _id, token: jwt.sign({ sub: String(_id), email, role, name: 'Pat Person' }) };
  }
  const liveDeals = (businessId: unknown) => offers.find({ businessId, 'external.provider': 'foodbell', status: OfferStatus.ACTIVE }).lean();
  /** Chooses the listing and passes the code; returns the sign-up's token. */
  async function codePassed(businessId: unknown, to?: 'shop' | 'foodbell') {
    const start = await call('post', '/onboarding', { businessId: String(businessId) }).expect(201);
    const sent = await call('post', `/onboarding/${start.body.token}/phone/send`, { channel: 'sms', to }).expect(201);
    await call('post', `/onboarding/${start.body.token}/phone/verify`, { code: sent.body.devCode }).expect(201);
    return start.body.token as string;
  }

  beforeAll(async () => {
    fake = fakeFoodbell();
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
    jwt = app.get(JwtService, { strict: false });
    users = app.get(getModelToken(User.name));
    businesses = app.get(getModelToken(Business.name));
    claims = app.get(getModelToken(Claim.name));
    offers = app.get(getModelToken(Offer.name));
    audit = app.get(getModelToken(AdminAuditLog.name));
    await app.get<Model<Plan>>(getModelToken(Plan.name)).insertMany(MVP_PLANS.map((p) => ({ ...p, stripe: {} })));
    await app.get(SettingsService).update({ foodbellVerification: true });
  });

  afterAll(async () => {
    delete process.env.FOODBELL_API_URL;
    delete process.env.FOODBELL_SHARED_SECRET;
    await app?.close();
    await new Promise((r) => fake?.server.close(r));
  });

  describe('business sign-up', () => {
    it('verifies with one code to the number Foodbell has, and puts the deals live on the Free plan', async () => {
      const { store, business, mobile } = await takeaway('Bella Verona', { store: { deals: [deal('v1'), deal('v2', { title: 'Free delivery over £20', kind: 'free_delivery', value: 0, label: 'Free delivery', minOrder: 20 })] } });
      const start = await call('post', '/onboarding', { businessId: String(business._id) }).expect(201);
      const { token } = start.body;
      expect(start.body).toMatchObject({ step: 'phone', foodbell: { storeName: 'Bella Verona', phoneHint: `•••• ${mobile.slice(-4)}` }, verified: false, prefill: null });

      const sent = await call('post', `/onboarding/${token}/phone/send`, { channel: 'sms' }).expect(201);
      expect(sent.body).toMatchObject({ codeTo: 'foodbell', phoneHint: `•••• ${mobile.slice(-4)}` });
      await call('post', `/onboarding/${token}/phone/verify`, { code: sent.body.devCode === '000000' ? '111111' : '000000' }).expect(400);
      // Who the owner is stays private until the code is right
      const before = await call('get', `/onboarding/${token}`).expect(200);
      expect(before.body.prefill).toBeNull();
      const passed = await call('post', `/onboarding/${token}/phone/verify`, { code: sent.body.devCode }).expect(201);
      expect(passed.body).toMatchObject({ step: 'account', prefill: { name: store.ownerName, email: store.ownerEmail } });

      const account = await call('post', `/onboarding/${token}/account`, { name: store.ownerName, email: store.ownerEmail, password: 'Verona-pass-1' }).expect(201);
      expect(account.body.onboarding).toMatchObject({ step: 'plan', verified: true, codeTo: 'foodbell' });
      for (const res of [start, sent, before, passed, account]) expect(JSON.stringify(res.body)).not.toContain(mobile.slice(3));

      const owner = await users.findOne({ email: store.ownerEmail }).lean();
      expect(await businesses.findById(business._id).lean()).toMatchObject({ verificationLevel: VerificationLevel.VERIFIED, ownerId: owner!._id, isFoodbellClient: true, foodbell: { storeId: store.id, status: 'connected' } });
      const claim = await claims.findById(account.body.onboarding.claimId).lean();
      expect(claim).toMatchObject({ status: ClaimStatus.APPROVED, phoneOtpPassed: false, foodbell: { storeId: store.id } });
      expect(claim?.reviewerId).toBeUndefined();
      // Foodbell is told which number was checked
      expect(fake.state.connects.find((c) => c.storeId === store.id)?.body).toMatchObject({ businessId: String(business._id), verifiedPhone: mobile });
      const note = await app.get<Model<Notification>>(getModelToken(Notification.name)).findOne({ userId: owner!._id, type: 'claim_approved' }).lean();
      expect(note?.body).toContain('Since you are already a verified Foodbell user, your verification is complete.');
      expect((await audit.findOne({ action: 'claim.approved', targetId: String(claim!._id) }).lean())?.actor).toMatchObject({ kind: 'system', component: 'foodbell-verification' });

      await waitFor(async () => (await liveDeals(business._id)).length === 2);
    });

    it('starts from the Foodbell web address alone, and lists the shop with its own details', async () => {
      const { store } = await takeaway('Curry Corner House', { listed: false });
      const start = await call('post', '/onboarding/foodbell', { store: `https://${store.domain}/menu` }).expect(201);
      expect(start.body).toMatchObject({ step: 'phone', business: { name: 'Curry Corner House', postcode: store.postcode, isNew: true }, foodbell: { storeName: 'Curry Corner House' } });
      const sent = await call('post', `/onboarding/${start.body.token}/phone/send`, { channel: 'sms' }).expect(201);
      await call('post', `/onboarding/${start.body.token}/phone/verify`, { code: sent.body.devCode }).expect(201);
      const user = await person();
      const view = await call('post', `/onboarding/${start.body.token}/attach`, {}, user.token).expect(201);
      expect(view.body).toMatchObject({ step: 'plan', verified: true });
      const created = await businesses.findOne({ name: 'Curry Corner House' }).lean();
      // The public phone is the shop's, never the owner's own
      expect(created).toMatchObject({ status: BusinessStatus.ACTIVE, verificationLevel: VerificationLevel.VERIFIED, phone: store.phone });
      await waitFor(async () => (await liveDeals(created!._id)).length === 1);
    });

    it('finds the existing listing from the shop phone, and turns away one that is already managed', async () => {
      const { store, business } = await takeaway('Listed Already Grill');
      const start = await call('post', '/onboarding/foodbell', { store: store.phone! }).expect(201);
      expect(start.body.business).toMatchObject({ _id: String(business._id), isNew: false });

      const owner = await person(Role.BUSINESS_OWNER);
      await businesses.updateOne({ _id: business._id }, { $set: { ownerId: owner._id, members: [{ userId: owner._id, role: BusinessMemberRole.OWNER, addedAt: new Date() }] } });
      const taken = await call('post', '/onboarding/foodbell', { store: store.domain }).expect(409);
      expect(taken.body.code).toBe('already_managed');
      // Claiming it by search is still possible, as a dispute on the usual evidence
      const search = await call('post', '/onboarding', { businessId: String(business._id) }).expect(201);
      expect(search.body.foodbell).toBeNull();
    });

    it('keeps two brands from one kitchen apart', async () => {
      const first = await takeaway('Smoky Joes Ribs');
      const second = await takeaway('Vegan Bowl Bar', { listed: false, store: { postcode: first.store.postcode, phone: first.store.phone } });
      const byPhone = await call('post', '/onboarding/foodbell', { store: first.store.phone! }).expect(400);
      expect(byPhone.body.code).toBe('foodbell_several');
      const start = await call('post', '/onboarding/foodbell', { store: second.store.domain }).expect(201);
      expect(start.body.business).toMatchObject({ name: 'Vegan Bowl Bar', isNew: true });
      expect((await call('post', '/onboarding', { businessId: String(first.business._id) }).expect(201)).body.foodbell.storeName).toBe('Smoky Joes Ribs');
    });

    it('still offers the shop line, which leads to the usual checks', async () => {
      const { business } = await takeaway('Shop Line Chippy');
      const token = await codePassed(business._id, 'shop');
      const user = await person();
      const view = await call('post', `/onboarding/${token}/attach`, {}, user.token).expect(201);
      expect(view.body).toMatchObject({ verified: false, codeTo: 'shop' });
      expect(await claims.findById(view.body.claimId).lean()).toMatchObject({ status: ClaimStatus.DRAFT, phoneOtpPassed: true });
      expect((await businesses.findById(business._id).lean())?.verificationLevel).toBe(VerificationLevel.CLAIM_PENDING);
    });

    it('does not offer it for a store Foodbell has not verified', async () => {
      const { store, business } = await takeaway('Not Checked Noodles', { store: { verified: false } });
      expect((await call('post', '/onboarding', { businessId: String(business._id) }).expect(201)).body.foodbell).toBeNull();
      await call('post', '/onboarding/foodbell', { store: store.domain }).expect(404);
    });

    it('carries on without Foodbell when it is down', async () => {
      const { store, business } = await takeaway('Outage Oven');
      const ready = await call('post', '/onboarding', { businessId: String(business._id) }).expect(201);
      fake.state.failPath = '/lookup';
      try {
        expect((await call('post', '/onboarding', { businessId: String(business._id) }).expect(201)).body).toMatchObject({ step: 'phone', foodbell: null });
        const res = await call('post', '/onboarding/foodbell', { store: store.domain }).expect(503);
        expect(res.body.message).not.toMatch(/internal/);
        // The number is asked for again before a code goes out; the shop line still works
        await call('post', `/onboarding/${ready.body.token}/phone/send`, { channel: 'sms' }).expect(503);
        await call('post', `/onboarding/${ready.body.token}/phone/send`, { channel: 'sms', to: 'shop' }).expect(201);
      } finally {
        fake.state.failPath = null;
      }
    });

    it('verifies even when the store can’t be connected yet, and connects it later', async () => {
      const { store, business } = await takeaway('Late Connect Pizza');
      const token = await codePassed(business._id);
      const user = await person();
      fake.state.failPath = '/connect';
      try {
        expect((await call('post', `/onboarding/${token}/attach`, {}, user.token).expect(201)).body.verified).toBe(true);
        expect((await businesses.findById(business._id).lean())?.foodbell).toBeUndefined();
      } finally {
        fake.state.failPath = null;
      }
      await app.get(FoodbellService).connectMissed();
      expect((await businesses.findById(business._id).lean())?.foodbell).toMatchObject({ storeId: store.id, status: 'connected' });
      await waitFor(async () => (await liveDeals(business._id)).length === 1);
    });

    it('leaves it to a moderator when the listing no longer matches the store', async () => {
      const { business } = await takeaway('Moved Away Balti');
      const token = await codePassed(business._id);
      await businesses.updateOne({ _id: business._id }, { $set: { postcode: 'M14 5TQ' } });
      const user = await person();
      const view = await call('post', `/onboarding/${token}/attach`, {}, user.token).expect(201);
      expect(view.body.verified).toBe(false);
      const claim = await claims.findById(view.body.claimId).lean();
      expect(claim?.status).toBe(ClaimStatus.PENDING);
      expect((await audit.findOne({ action: 'claim.foodbell_needs_review', targetId: String(claim!._id) }).lean())?.after).toMatchObject({ reason: 'details_differ' });
      // It can be approved there: the code counts as the phone check
      const moderator = await person(Role.MODERATOR);
      const detail = await call('get', `/admin/claims/${claim!._id}`, undefined, moderator.token).expect(200);
      expect(detail.body.evidence).toMatchObject({ phone: true, foodbell: true, canSubmit: true });
      await call('post', `/admin/claims/${claim!._id}/approve`, {}, moderator.token).expect(201);
    });

    it('leaves it to a moderator when the claimant is linked to a suspended business', async () => {
      const { business } = await takeaway('Second Chance Kebab');
      const user = await person(Role.BUSINESS_OWNER);
      await businesses.create({ name: 'Closed Down', slug: 'closed-down', postcode: 'LS1 1AA', status: BusinessStatus.SUSPENDED, members: [{ userId: user._id, role: BusinessMemberRole.OWNER, addedAt: new Date() }] });
      const token = await codePassed(business._id);
      expect((await call('post', `/onboarding/${token}/attach`, {}, user.token).expect(201)).body.verified).toBe(false);
      expect((await businesses.findById(business._id).lean())?.verificationLevel).toBe(VerificationLevel.CLAIM_PENDING);
    });

    it('is off until an admin turns it on', async () => {
      const { store, business } = await takeaway('Switched Off Sushi');
      const settings = app.get(SettingsService);
      expect((await call('get', '/site').expect(200)).body.foodbellVerification).toBe(true);
      await settings.update({ foodbellVerification: false });
      try {
        const asked = fake.state.seen.length;
        expect((await call('post', '/onboarding', { businessId: String(business._id) }).expect(201)).body.foodbell).toBeNull();
        await call('post', '/onboarding/foodbell', { store: store.domain }).expect(503);
        expect(fake.state.seen.length).toBe(asked);
        expect((await call('get', '/site').expect(200)).body.foodbellVerification).toBe(false);
      } finally {
        await settings.update({ foodbellVerification: true });
      }
    });
  });

  describe('a claim already open in the dashboard', () => {
    it('finishes with one code, and submits the offers saved meanwhile', async () => {
      const { business, mobile } = await takeaway('Halfway There Thai');
      const user = await person();
      const claim = await call('post', '/claims', { businessId: String(business._id) }, user.token).expect(201);
      const sentToShop = await call('post', `/claims/${claim.body._id}/phone/send`, { channel: 'sms' }, user.token).expect(201);
      await call('post', `/claims/${claim.body._id}/phone/verify`, { code: sentToShop.body.devCode }, user.token).expect(201);
      const draft = await call('post', `/businesses/${business._id}/offers`, { title: 'Ten percent off collection', discountType: 'percent', value: 10, redemptionType: 'show_in_store', submit: true }, user.token).expect(201);
      expect(draft.body.offer.status).toBe(OfferStatus.DRAFT);

      const options = await call('get', `/claims/${claim.body._id}/foodbell`, undefined, user.token).expect(200);
      expect(options.body).toEqual({ available: true, storeName: 'Halfway There Thai', phoneHint: `•••• ${mobile.slice(-4)}`, canText: true });
      const stranger = await person();
      await call('get', `/claims/${claim.body._id}/foodbell`, undefined, stranger.token).expect(404);

      const sent = await call('post', `/claims/${claim.body._id}/foodbell/send`, { channel: 'sms' }, user.token).expect(201);
      // The code for one number is no good for the other check
      await call('post', `/claims/${claim.body._id}/foodbell/verify`, { code: sent.body.devCode === '000000' ? '111111' : '000000' }, user.token).expect(400);
      const done = await call('post', `/claims/${claim.body._id}/foodbell/verify`, { code: sent.body.devCode }, user.token).expect(201);
      expect(done.body).toMatchObject({ status: ClaimStatus.APPROVED, business: { verificationLevel: VerificationLevel.VERIFIED }, foodbellCheck: { storeName: 'Halfway There Thai' } });
      expect(JSON.stringify(done.body)).not.toContain(mobile.slice(3));
      // The owner's own offer still gets the Free plan's review
      expect((await offers.findById(draft.body.offer._id).lean())?.status).toBe(OfferStatus.PENDING);
      await waitFor(async () => (await liveDeals(business._id)).length === 1);
    });

    it('keeps a claim a stranger gave up on out of the owner’s dashboard', async () => {
      const { business } = await takeaway('Forgotten Claim Grill');
      const stranger = await person();
      await call('post', '/claims', { businessId: String(business._id) }, stranger.token).expect(201);
      const user = await person();
      const claim = await call('post', '/claims', { businessId: String(business._id) }, user.token).expect(201);
      const sent = await call('post', `/claims/${claim.body._id}/foodbell/send`, { channel: 'sms' }, user.token).expect(201);
      await call('post', `/claims/${claim.body._id}/foodbell/verify`, { code: sent.body.devCode }, user.token).expect(201);
      const dashboard = await call('get', `/businesses/${business._id}/manage`, undefined, user.token).expect(200);
      expect(dashboard.body).toMatchObject({ myRole: 'owner', business: { verificationLevel: VerificationLevel.VERIFIED }, openClaim: null });
    });

    it('is not offered on a listing someone else runs', async () => {
      const { business } = await takeaway('Contested Cantina');
      const owner = await person(Role.BUSINESS_OWNER);
      const rival = await person();
      const claim = await call('post', '/claims', { businessId: String(business._id) }, rival.token).expect(201);
      await businesses.updateOne({ _id: business._id }, { $set: { ownerId: owner._id, members: [{ userId: owner._id, role: BusinessMemberRole.OWNER, addedAt: new Date() }] } });
      expect((await call('get', `/claims/${claim.body._id}/foodbell`, undefined, rival.token).expect(200)).body).toEqual({ available: false });
      await call('post', `/claims/${claim.body._id}/foodbell/send`, { channel: 'sms' }, rival.token).expect(400);
    });
  });

  // Works with Foodbell's API as it is today: no lookup, and no "verified" in the snapshot
  describe('connecting with a code from Foodbell', () => {
    async function shopPhonePassed(name: string) {
      const { business, store } = await takeaway(name);
      const owner = await person(Role.BUSINESS_OWNER);
      await businesses.updateOne({ _id: business._id }, { $set: { verificationLevel: VerificationLevel.CLAIM_PENDING, ownerId: owner._id, members: [{ userId: owner._id, role: BusinessMemberRole.OWNER, addedAt: new Date() }] } });
      const claim = await claims.create({ businessId: business._id, userId: owner._id, kind: ClaimKind.EXISTING, status: ClaimStatus.DRAFT, phoneOtpPassed: true });
      return { business, store, owner, claim };
    }

    it('verifies an owner who passed the shop phone check, and their deals go live', async () => {
      const { business, store, owner, claim } = await shopPhonePassed('Code Connect Pizza');
      fake.state.snapshot = snapshot([deal('c1')], { id: 'code-store-1', name: store.name, postcode: store.postcode, phone: store.phone });
      const res = await call('post', `/businesses/${business._id}/foodbell/connect`, { code: CODE }, owner.token).expect(201);
      expect(res.body).toMatchObject({ verified: true, connection: { status: 'connected' } });
      expect((await claims.findById(claim._id).lean())?.status).toBe(ClaimStatus.APPROVED);
      expect(await liveDeals(business._id)).toHaveLength(1);
    });

    it.each([
      ['a different shop’s store', 'Unproven Diner', { name: 'Somewhere Else', postcode: 'M14 5TQ' }],
      ['a store Foodbell says it has not verified', 'Unchecked Cafe', { verified: false }],
    ])('connects but does not verify with %s', async (_label, name, store) => {
      const { business, owner, claim, store: own } = await shopPhonePassed(name);
      fake.state.snapshot = snapshot([deal('u1')], { id: `code-store-${name}`, name: own.name, postcode: own.postcode, phone: own.phone, ...store });
      const res = await call('post', `/businesses/${business._id}/foodbell/connect`, { code: CODE }, owner.token).expect(201);
      expect(res.body.verified).toBe(false);
      expect((await claims.findById(claim._id).lean())?.status).toBe(ClaimStatus.DRAFT);
      expect(await liveDeals(business._id)).toHaveLength(0);
    });
  });

  describe('Foodbell deals on the Free plan', () => {
    const webhook = (storeId: string) => {
      const body = JSON.stringify({ id: `w${++n}`, type: 'store.updated', storeId });
      return request(http).post('/api/integrations/foodbell/webhook').set('Content-Type', 'application/json').set('x-truoffers-signature', signRequest(SECRET, 'POST', '/api/integrations/foodbell/webhook', body)).send(body).expect(200);
    };

    it('go live as soon as Foodbell announces them, except where a moderator is needed', async () => {
      const { business, store } = await takeaway('Prompt Promo Peri', { store: { deals: [] } });
      const user = await person();
      await call('post', `/onboarding/${await codePassed(business._id)}/attach`, {}, user.token).expect(201);
      await waitFor(async () => !!(await businesses.findById(business._id).lean())?.foodbell?.lastSyncAt);
      const offer = (id: string) => offers.findOne({ businessId: business._id, 'external.id': id }).lean();

      store.deals = [deal('p1'), deal('p2', { title: '90% off everything', value: 90, label: '90% off' })];
      await webhook(store.id);
      await waitFor(async () => !!(await offer('p2')));
      expect((await offer('p1'))?.status).toBe(OfferStatus.ACTIVE);
      expect(await offer('p2')).toMatchObject({ status: OfferStatus.PENDING, moderationFlags: ['discount_too_high'] });

      // Turned down here, then changed in Foodbell: a moderator looks again, however often it syncs
      await offers.updateOne({ _id: (await offer('p2'))!._id }, { $set: { status: OfferStatus.REJECTED } });
      store.deals = [deal('p1'), deal('p2', { title: '30% off everything', value: 30, label: '30% off' })];
      await webhook(store.id);
      await waitFor(async () => (await offer('p2'))?.value === 30);
      expect(await offer('p2')).toMatchObject({ status: OfferStatus.PENDING, moderationFlags: ['previously_rejected'] });
      store.deals = [deal('p1'), deal('p2', { title: '35% off everything', value: 35, label: '35% off' })];
      await webhook(store.id);
      await waitFor(async () => (await offer('p2'))?.value === 35);
      expect((await offer('p2'))?.status).toBe(OfferStatus.PENDING);

      // Waiting only because of the plan, from before this rule: released by the next sync
      await offers.updateOne({ _id: (await offer('p1'))!._id }, { $set: { status: OfferStatus.PENDING } });
      await webhook(store.id);
      await waitFor(async () => (await offer('p1'))?.status === OfferStatus.ACTIVE);
    });
  });
});
