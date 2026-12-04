import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import { Connection, Model } from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcryptjs';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { Role } from '../../src/common/enums';
import { EmailLog } from '../../src/schemas/email.schema';
import { LoginCode } from '../../src/schemas/login-code.schema';
import { User } from '../../src/schemas/user.schema';

/**
 * Customer sign-in without a password: an emailed 6-digit code or one-tap link. The first use creates the
 * account; business and staff accounts are sent to Business login instead.
 */
describe('Customer sign-in by emailed code or link', () => {
  let app: NestExpressApplication;
  let http: Server;
  let users: Model<User>;
  let codes: Model<LoginCode>;
  let emails: Model<EmailLog>;

  // The auth routes allow 10 requests a minute per IP; each call here comes from its own address
  let ip = 0;
  const post = (path: string, body: object) =>
    request(http)
      .post(`/api/auth/${path}`)
      .set('X-Forwarded-For', `10.0.${Math.floor(++ip / 250)}.${ip % 250}`)
      .send(body);
  // Lets a test ask for a fresh code without waiting out the resend gap
  const allowResend = (email: string) => codes.updateOne({ email }, { $set: { sentAt: new Date(0) } });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true, logger: ['error'] }));
    const connection = app.get<Connection>(getConnectionToken());
    await connection.dropDatabase();
    await Promise.all(Object.values(connection.models).map((m) => m.syncIndexes()));
    await app.listen(0, '127.0.0.1');
    http = app.getHttpServer();
    users = app.get(getModelToken(User.name));
    codes = app.get(getModelToken(LoginCode.name));
    emails = app.get(getModelToken(EmailLog.name));

    await users.insertMany([
      { name: 'Owner', email: 'owner@shop.test', role: Role.BUSINESS_OWNER, passwordHash: await bcrypt.hash('Shop-pass-1', 4) },
      { name: 'Admin', email: 'admin@site.test', role: Role.SUPER_ADMIN, passwordHash: 'x' },
      { name: 'Old Customer', email: 'old@customer.test', role: Role.CUSTOMER, passwordHash: 'x' },
    ]);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('emails a code that signs a new customer in once, creating the account', async () => {
    const start = await post('login-code', { email: 'New@Customer.test' }).expect(201);
    expect(start.body).toMatchObject({ sent: true, resendAfterSeconds: 30 });
    expect(start.body.devCode).toMatch(/^\d{6}$/);
    expect(await users.countDocuments({ email: 'new@customer.test' })).toBe(0);

    const mail = await emails.findOne({ to: 'new@customer.test', template: 'login_code' }).lean();
    expect(mail?.subject).toContain(start.body.devCode);
    expect(mail?.body).toContain('/login/verify?token=');

    const session = await post('login-code/verify', { email: 'new@customer.test', code: start.body.devCode }).expect(201);
    expect(session.body.accessToken).toBeTruthy();
    expect(session.body.user).toMatchObject({ email: 'new@customer.test', role: Role.CUSTOMER, emailVerified: true, name: 'new' });

    // Single use
    await post('login-code/verify', { email: 'new@customer.test', code: start.body.devCode }).expect(400);
  });

  it('waits before sending another code', async () => {
    await post('login-code', { email: 'patient@customer.test' }).expect(201);
    await post('login-code', { email: 'patient@customer.test' }).expect(429);
  });

  it('spends a code after five wrong tries', async () => {
    const start = await post('login-code', { email: 'guesser@customer.test' }).expect(201);
    const wrong = start.body.devCode === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await post('login-code/verify', { email: 'guesser@customer.test', code: wrong }).expect(400);
    // Even the right code no longer works
    const res = await post('login-code/verify', { email: 'guesser@customer.test', code: start.body.devCode }).expect(400);
    expect(res.body.message).toMatch(/too many tries/i);

    // A new code replaces it
    await allowResend('guesser@customer.test');
    const again = await post('login-code', { email: 'guesser@customer.test' }).expect(201);
    await post('login-code/verify', { email: 'guesser@customer.test', code: again.body.devCode }).expect(201);
  });

  it('signs in with the emailed link once, keeping a safe return path', async () => {
    const start = await post('login-code', { email: 'old@customer.test', next: '/offers?postcode=LS6' }).expect(201);
    const url = new URL(start.body.devLoginUrl);
    expect(url.pathname).toBe('/login/verify');
    expect(url.searchParams.get('next')).toBe('/offers?postcode=LS6');

    const session = await post('login-link/verify', { token: url.searchParams.get('token') }).expect(201);
    // An existing customer keeps their account
    expect(session.body.user).toMatchObject({ email: 'old@customer.test', name: 'Old Customer', role: Role.CUSTOMER });
    await post('login-link/verify', { token: url.searchParams.get('token') }).expect(400);

    // A link back to another site is dropped
    await allowResend('old@customer.test');
    const offsite = await post('login-code', { email: 'old@customer.test', next: '//evil.test' }).expect(201);
    expect(new URL(offsite.body.devLoginUrl).searchParams.get('next')).toBeNull();
  });

  it('sends business and staff accounts to Business login, without a code', async () => {
    for (const email of ['owner@shop.test', 'admin@site.test']) {
      const res = await post('login-code', { email }).expect(400);
      expect(res.body.message).toMatch(/Business login/);
      expect(await codes.countDocuments({ email })).toBe(0);
    }
  });

  it('points email-code customers to customer sign-in from the password form', async () => {
    const res = await post('login', { email: 'new@customer.test', password: 'whatever1' }).expect(401);
    expect(res.body.message).toMatch(/customer sign-in/);
  });

  it('lets a business account add sign-in codes by text, asks for one at login, and turns them off with the password', async () => {
    const login = () => post('login', { email: 'owner@shop.test', password: 'Shop-pass-1' });
    const first = await login().expect(201);
    expect(first.body.accessToken).toBeTruthy();
    const auth = { Authorization: `Bearer ${first.body.accessToken}` };
    const authed = (path: string, body: object) => post(path, body).set(auth);

    await authed('sms-2fa/start', { phone: 'not a phone' }).expect(400);
    const setup = await authed('sms-2fa/start', { phone: '07400 123456' }).expect(201);
    expect(setup.body).toMatchObject({ sent: true, phoneHint: '•••• 456' });
    await authed('sms-2fa/enable', { code: setup.body.devCode === '000000' ? '111111' : '000000' }).expect(400);
    const on = await authed('sms-2fa/enable', { code: setup.body.devCode }).expect(201);
    expect(on.body.smsTwoFactor).toEqual({ enabled: true, phoneHint: '•••• 456' });

    // The password alone is no longer enough
    const challenge = await login().expect(201);
    expect(challenge.body).toMatchObject({ twoFactorRequired: true, method: 'sms', phoneHint: '•••• 456' });
    expect(challenge.body.accessToken).toBeUndefined();
    const { challengeToken } = challenge.body;
    await post('2fa/sms/verify', { challengeToken, code: challenge.body.devCode === '000000' ? '111111' : '000000' }).expect(401);
    const resent = await post('2fa/sms/resend', { challengeToken }).expect(201);
    const session = await post('2fa/sms/verify', { challengeToken, code: resent.body.devCode }).expect(201);
    expect(session.body.user.email).toBe('owner@shop.test');

    // Turning it off needs the password
    await authed('sms-2fa/disable', { password: 'wrong-pass' }).expect(401);
    await authed('sms-2fa/disable', { password: 'Shop-pass-1' }).expect(201);
    expect((await login().expect(201)).body.accessToken).toBeTruthy();
  });

  it('keeps sign-in codes by text to business accounts', async () => {
    const start = await post('login-code', { email: 'texter@customer.test' }).expect(201);
    const session = await post('login-code/verify', { email: 'texter@customer.test', code: start.body.devCode }).expect(201);
    await post('sms-2fa/start', { phone: '07400 123456' }).set({ Authorization: `Bearer ${session.body.accessToken}` }).expect(403);
  });

  it('records "email me offers" consent only when ticked, and never opts anyone out', async () => {
    const signUp = async (email: string, marketingEmails?: boolean) => {
      const start = await post('login-code', { email, ...(marketingEmails === undefined ? {} : { marketingEmails }) }).expect(201);
      return post('login-code/verify', { email, code: start.body.devCode }).expect(201);
    };
    const consent = async (email: string) => users.findOne({ email }).lean();

    await signUp('quiet@customer.test');
    expect(await consent('quiet@customer.test')).toMatchObject({ marketingEmails: false });
    expect((await consent('quiet@customer.test'))?.marketingConsentAt).toBeUndefined();

    await signUp('keen@customer.test', true);
    const keen = await consent('keen@customer.test');
    expect(keen).toMatchObject({ marketingEmails: true });
    expect(keen?.marketingConsentAt).toBeInstanceOf(Date);

    // Ticking later opts an existing customer in; an unticked sign-in leaves the choice alone
    await allowResend('quiet@customer.test');
    await signUp('quiet@customer.test', true);
    expect(await consent('quiet@customer.test')).toMatchObject({ marketingEmails: true });
    await allowResend('keen@customer.test');
    await signUp('keen@customer.test', false);
    expect(await consent('keen@customer.test')).toMatchObject({ marketingEmails: true });

    // Consent ticked with the code also applies when the emailed link is used instead
    const start = await post('login-code', { email: 'linked@customer.test', marketingEmails: true }).expect(201);
    await post('login-link/verify', { token: new URL(start.body.devLoginUrl).searchParams.get('token') }).expect(201);
    expect(await consent('linked@customer.test')).toMatchObject({ marketingEmails: true });
  });
});
