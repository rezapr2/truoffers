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
import { BusinessMemberRole, BusinessStatus, ClaimKind, Role, VerificationLevel } from '../../src/common/enums';
import { MVP_PLANS } from '../../src/seed/mvp-defaults';
import { Business } from '../../src/schemas/business.schema';
import { Claim } from '../../src/schemas/claim.schema';
import { Plan } from '../../src/schemas/plan.schema';
import { SiteSettings } from '../../src/schemas/site-settings.schema';
import { User } from '../../src/schemas/user.schema';

/**
 * Business sign-up in four steps (/claim-your-business): find or add the takeaway, prove the shop line, create the
 * account, choose a plan. The first two steps happen before there is an account.
 */
describe('Business onboarding (claim flow)', () => {
  let app: NestExpressApplication;
  let http: Server;
  let users: Model<User>;
  let businesses: Model<Business>;
  let claims: Model<Claim>;
  let jwt: JwtService;

  // Each call comes from its own address, so the per-IP limits don't get in the way of the tests
  let ip = 0;
  const call = (method: 'get' | 'post', path: string, body?: object, token?: string) => {
    const req = request(http)[method](`/api${path}`).set('X-Forwarded-For', `10.1.${Math.floor(++ip / 250)}.${ip % 250}`);
    if (token) req.set('Authorization', `Bearer ${token}`);
    return body ? req.send(body) : req;
  };
  const tokenFor = (u: { _id: Types.ObjectId; email: string; role: Role; name: string }) =>
    jwt.sign({ sub: String(u._id), email: u.email, role: u.role, name: u.name });
  const otherCode = (code: string) => (code === '000000' ? '111111' : '000000');

  const listing = (name: string, postcode: string, phone: string, extra: Record<string, unknown> = {}) => ({
    name,
    slug: name.toLowerCase().replace(/\s+/g, '-'),
    postcode,
    phone,
    town: 'Leeds',
    ...deriveBusinessIdentity({ name, postcode, phone }),
    ...extra,
  });

  let pizza: { _id: Types.ObjectId };
  let grill: { _id: Types.ObjectId };
  let kebab: { _id: Types.ObjectId };
  const owner = { _id: new Types.ObjectId(), name: 'Grill Owner', email: 'owner@grill.test', role: Role.BUSINESS_OWNER };
  const customer = { _id: new Types.ObjectId(), name: 'Cus Tomer', email: 'cus@tomer.test', role: Role.CUSTOMER };
  const supplier = { _id: new Types.ObjectId(), name: 'Sup Plier', email: 'sup@plier.test', role: Role.SUPPLIER };

  beforeAll(async () => {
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
    await app.get<Model<Plan>>(getModelToken(Plan.name)).insertMany(MVP_PLANS.map((p) => ({ ...p, stripe: {} })));
    await app.get<Model<SiteSettings>>(getModelToken(SiteSettings.name)).create({ key: 'site' });
    await users.insertMany([owner, customer, supplier].map((u) => ({ ...u, emailVerifiedAt: new Date(), passwordHash: 'x' })));
    [pizza, grill, kebab] = await businesses.create([
      listing('Pizza Place', 'LS6 1AA', '0113 496 0001'),
      listing('Owned Grill', 'LS6 2BB', '0113 496 0002', {
        verificationLevel: VerificationLevel.VERIFIED,
        ownerId: owner._id,
        members: [{ userId: owner._id, role: BusinessMemberRole.OWNER, addedAt: new Date() }],
      }),
      listing('Kebab Corner', 'LS6 3CC', '0113 496 0003'),
    ]);
  });

  afterAll(async () => {
    await app?.close();
  });

  /** Steps 1 and 2 for an existing listing; returns the sign-up token. */
  async function phoneChecked(businessId: Types.ObjectId, userToken?: string) {
    const start = await call('post', '/onboarding', { businessId: String(businessId) }, userToken).expect(201);
    const sent = await call('post', `/onboarding/${start.body.token}/phone/send`, { channel: 'sms' }, userToken).expect(201);
    await call('post', `/onboarding/${start.body.token}/phone/verify`, { code: sent.body.devCode }).expect(201);
    return start.body.token as string;
  }

  it('takes a guest from an existing listing to an owner account and a chosen plan, keeping progress', async () => {
    const start = await call('post', '/onboarding', { businessId: String(pizza._id) }).expect(201);
    const { token } = start.body;
    // A landline: the page offers the call before the text
    expect(start.body).toMatchObject({ step: 'phone', business: { name: 'Pizza Place', isNew: false }, phoneCheck: { phoneHint: '•••• 0001', canText: false } });

    const sent = await call('post', `/onboarding/${token}/phone/send`, { channel: 'sms' }).expect(201);
    expect(sent.body.devCode).toMatch(/^\d{6}$/);
    await call('post', `/onboarding/${token}/phone/send`, { channel: 'call' }).expect(429);
    const wrong = await call('post', `/onboarding/${token}/phone/verify`, { code: otherCode(sent.body.devCode) }).expect(400);
    expect(wrong.body.message).toMatch(/2 attempts left/);
    // No account can be made before the shop line is proven
    await call('post', `/onboarding/${token}/account`, { name: 'Pat Pizza', email: 'pat@pizza.test', password: 'Pizza-pass-1' }).expect(400);
    await call('post', `/onboarding/${token}/phone/verify`, { code: sent.body.devCode }).expect(201);

    // Coming back later resumes at the account step; the takeaway can no longer be swapped
    expect((await call('get', `/onboarding/${token}`).expect(200)).body.step).toBe('account');
    await call('post', `/onboarding/${token}/business`, { businessId: String(kebab._id) }).expect(400);

    const taken = await call('post', `/onboarding/${token}/account`, { name: 'Someone', email: 'cus@tomer.test', password: 'Pizza-pass-1' }).expect(409);
    expect(taken.body.code).toBe('account_exists');

    const account = await call('post', `/onboarding/${token}/account`, { name: 'Pat Pizza', email: 'pat@pizza.test', password: 'Pizza-pass-1', marketingEmails: true }).expect(201);
    expect(account.body.accessToken).toBeTruthy();
    expect(account.body.user).toMatchObject({ email: 'pat@pizza.test', role: Role.BUSINESS_OWNER, emailVerified: false });
    expect(account.body.onboarding.step).toBe('plan');

    // The phone check counts on the claim, and the person runs the listing at level 1
    const pat = await users.findOne({ email: 'pat@pizza.test' }).lean();
    expect(pat?.marketingEmails).toBe(true);
    const claim = await claims.findById(account.body.onboarding.claimId).lean();
    expect(claim).toMatchObject({ kind: ClaimKind.EXISTING, phoneOtpPassed: true, status: 'draft' });
    const listed = await businesses.findById(pizza._id).lean();
    expect(listed?.verificationLevel).toBe(VerificationLevel.CLAIM_PENDING);
    expect(listed?.members.map((m) => String(m.userId))).toContain(String(pat!._id));

    // Step 4: someone else can't choose for them; a paid plan waits for verification
    await call('post', `/onboarding/${token}/plan`, { planKey: 'standard' }, tokenFor(customer)).expect(403);
    await call('post', `/onboarding/${token}/plan`, { planKey: 'no-such-plan' }, account.body.accessToken).expect(400);
    const done = await call('post', `/onboarding/${token}/plan`, { planKey: 'standard' }, account.body.accessToken).expect(201);
    expect(done.body).toMatchObject({ step: 'done', planKey: 'standard' });
    expect((await businesses.findById(pizza._id).lean())?.plannedPlanKey).toBe('standard');
    const billing = await call('get', `/businesses/${pizza._id}/billing`, undefined, account.body.accessToken).expect(200);
    expect(billing.body.business.plannedPlanKey).toBe('standard');
    expect(billing.body.canBuy).toBe(false);

    // The claim can't go to a moderator until the email is confirmed
    const submit = await call('post', `/claims/${claim!._id}/submit`, {}, account.body.accessToken).expect(403);
    expect(submit.body.code).toBe('email_unverified');
  });

  it('adds a takeaway that is not listed, after a duplicate check, and only creates it with the account', async () => {
    const dup = await call('post', '/onboarding', { business: { name: 'Kebab Korner', postcode: 'LS6 3CC', phone: '0113 496 0003' } }).expect(409);
    expect(dup.body.code).toBe('possible_duplicates');
    await call('post', '/onboarding', { business: { name: 'Noodle Bar', postcode: 'LS6 9ZZ', phone: 'nope' } }).expect(400);

    // A street typed as the town would get a town page of its own
    const street = await call('post', '/onboarding', { business: { name: 'Noodle Bar', postcode: 'LS6 9ZZ', phone: '0113 496 0099', town: 'Otley Road' } }).expect(400);
    expect(street.body).toMatchObject({ code: 'unknown_town', message: expect.stringContaining('“Otley Road” near LS6 9ZZ') });

    const start = await call('post', '/onboarding', { business: { name: 'Noodle Bar', postcode: 'LS6 9ZZ', phone: '0113 496 0099', town: 'Leeds' } }).expect(201);
    expect(start.body.business).toMatchObject({ name: 'Noodle Bar', isNew: true });
    const sent = await call('post', `/onboarding/${start.body.token}/phone/send`, { channel: 'call' }).expect(201);
    await call('post', `/onboarding/${start.body.token}/phone/verify`, { code: sent.body.devCode }).expect(201);
    expect(await businesses.countDocuments({ name: 'Noodle Bar' })).toBe(0);

    const account = await call('post', `/onboarding/${start.body.token}/account`, { name: 'Nina Noodle', email: 'nina@noodle.test', password: 'Noodle-pass-1' }).expect(201);
    const created = await businesses.findOne({ name: 'Noodle Bar' }).lean();
    expect(created).toMatchObject({ status: BusinessStatus.PENDING, verificationLevel: VerificationLevel.CLAIM_PENDING });
    // Still "Add your takeaway", though it now has a listing
    expect(account.body.onboarding.business).toMatchObject({ name: 'Noodle Bar', isNew: true });
    expect((await claims.findById(account.body.onboarding.claimId).lean())?.kind).toBe(ClaimKind.NEW);

    // Free needs no checkout and leaves nothing planned
    const done = await call('post', `/onboarding/${start.body.token}/plan`, { planKey: 'free' }, account.body.accessToken).expect(201);
    expect(done.body.step).toBe('done');
    expect(created?.plannedPlanKey).toBeUndefined();
  });

  it('offers the text first when the shop line is a mobile', async () => {
    const van = await businesses.create(listing('Taco Van', 'LS6 5EE', '07400 123456'));
    const start = await call('post', '/onboarding', { businessId: String(van._id) }).expect(201);
    expect(start.body.phoneCheck).toMatchObject({ phoneHint: '•••• 3456', canText: true });
  });

  it('puts the claim on a signed-in customer, who becomes the owner', async () => {
    const token = await phoneChecked(kebab._id, tokenFor(customer));
    await call('post', `/onboarding/${token}/attach`, {}).expect(401);
    const view = await call('post', `/onboarding/${token}/attach`, {}, tokenFor(customer)).expect(201);
    expect(view.body.step).toBe('plan');
    expect((await users.findById(customer._id).lean())?.role).toBe(Role.BUSINESS_OWNER);
    // Attaching again is harmless
    await call('post', `/onboarding/${token}/attach`, {}, tokenFor(customer)).expect(201);
  });

  it('turns away suppliers, and makes a claim on an owned listing a dispute', async () => {
    const supplierToken = await phoneChecked(pizza._id);
    await call('post', `/onboarding/${supplierToken}/attach`, {}, tokenFor(supplier)).expect(403);

    const token = await phoneChecked(grill._id);
    const account = await call('post', `/onboarding/${token}/account`, { name: 'Rival', email: 'rival@grill.test', password: 'Grill-pass-1' }).expect(201);
    const claim = await claims.findById(account.body.onboarding.claimId).lean();
    expect(claim?.status).toBe('disputed');
    expect((await businesses.findById(grill._id).lean())?.frozen).toBe(true);
  });

  it('limits codes to one shop line across sign-ups', async () => {
    const line = await businesses.create(listing('Busy Line', 'LS6 4DD', '0113 496 0004'));
    let last = 0;
    for (let i = 0; i < 9; i++) {
      const start = await call('post', '/onboarding', { businessId: String(line._id) }).expect(201);
      last = (await call('post', `/onboarding/${start.body.token}/phone/send`, { channel: 'sms' })).status;
      if (i < 8) expect(last).toBe(201);
    }
    expect(last).toBe(429);
  });

  it('forgets unknown or made-up sign-ups', async () => {
    const res = await call('get', '/onboarding/not-a-real-token-but-long-enough').expect(404);
    expect(res.body.code).toBe('onboarding_expired');
  });
});
