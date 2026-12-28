import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import * as bcrypt from 'bcryptjs';
import QRCode from 'qrcode';
import { User, UserDocument, UserStatus } from '../schemas/user.schema';
import { LoginEvent, LoginEventDocument } from '../schemas/login-event.schema';
import { LoginCode, LoginCodeDocument } from '../schemas/login-code.schema';
import { Role } from '../common/enums';
import type { AuthUser } from '../common/decorators';
import { capabilitiesOf, isStaff } from '../common/permissions';
import { decryptSecret, encryptSecret, randomDigits, randomToken, sha256 } from '../platform/crypto';
import { EmailService, siteUrl } from '../platform/email.service';
import { PhoneVerificationService } from '../platform/phone-verification.service';
import { normaliseUkPhone } from '../common/business-identity';
import { SettingsService } from '../platform/settings.service';
import { LoginDto, RegisterDto } from './auth.dto';
import { OAuthProfile } from './oauth.service';
import { JwtStrategy, staffTwoFactorRequired, TokenPayload } from './jwt.strategy';
import { generateTotpSecret, otpauthUrl, verifyTotp } from './totp';
import { AnalyticsService } from '../analytics/analytics.module';

const SIGNUP_ROLES = [Role.CUSTOMER, Role.BUSINESS_OWNER, Role.SUPPLIER];
// Accounts that sign in at Business login and may turn on sign-in codes by text
const BUSINESS_ROLES: string[] = [Role.BUSINESS_OWNER, Role.BUSINESS_STAFF, Role.SUPPLIER];
const EMAIL_TOKEN_HOURS = 48;
const RESET_TOKEN_MINUTES = 60;
const CHALLENGE_MINUTES = 10;
const IMPERSONATION_MINUTES = 30;
// Passwordless customer sign-in (emailed code + link)
const LOGIN_CODE_MINUTES = 15;
const LOGIN_CODE_RESEND_SECONDS = 30;
const LOGIN_CODE_MAX_ATTEMPTS = 5;
export const CUSTOMER_LOGIN_ONLY = 'This email belongs to a business account. Use Business login instead.';

/** "•••• 567": enough to recognise your own number. */
const phoneHint = (e164?: string) => (e164 ? `•••• ${e164.slice(-3)}` : '');

/** "Email me offers and news" ticked at sign-in: opt in, recording when (an existing opt-in keeps its date). */
function optIn(user: UserDocument) {
  if (user.marketingEmails) return;
  user.marketingEmails = true;
  user.marketingConsentAt = new Date();
}

/** A path on this site to return to, or nothing (never another origin). */
const safeNext = (next?: string) => (next && next.startsWith('/') && !next.startsWith('//') ? next : undefined);

export interface RequestMeta {
  ip?: string;
  userAgent?: string;
}

// What a login returns: a session, or the second-factor step staff must complete first.
export type LoginResult =
  | { accessToken: string; user: ReturnType<AuthService['publicUser']> }
  | { twoFactorRequired: true; challengeToken: string }
  | { twoFactorRequired: true; method: 'sms'; challengeToken: string; phoneHint: string; devCode?: string }
  | { twoFactorSetupRequired: true; challengeToken: string };

const notInProduction = () => process.env.NODE_ENV !== 'production';

@Injectable()
export class AuthService {
  constructor(
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @InjectModel(LoginEvent.name) private loginEvents: Model<LoginEventDocument>,
    @InjectModel(LoginCode.name) private loginCodes: Model<LoginCodeDocument>,
    private jwtService: JwtService,
    private email: EmailService,
    private settings: SettingsService,
    private strategy: JwtStrategy,
    private phoneVerification: PhoneVerificationService,
    private analytics: AnalyticsService,
  ) {}

  /** The funnel's last step: a new account, however it was made. Never blocks sign-up. */
  private signedUp(method: string, role: string) {
    void this.analytics.record('sign_up', { metadata: { method, role } }).catch(() => {});
  }

  async register(dto: RegisterDto, meta: RequestMeta = {}) {
    const email = dto.email.toLowerCase();
    const existing = await this.userModel.findOne({ email });
    if (existing) throw new ConflictException('An account with this email already exists');

    const role = dto.role && SIGNUP_ROLES.includes(dto.role) ? dto.role : Role.CUSTOMER;
    const passwordHash = await bcrypt.hash(dto.password, 10);
    const user = await this.userModel.create({
      name: dto.name,
      email,
      phone: dto.phone,
      postcode: dto.postcode,
      passwordHash,
      role,
      ...(dto.marketingEmails ? { marketingEmails: true, marketingConsentAt: new Date() } : {}),
    });
    this.signedUp('password', role);
    const devVerifyUrl = await this.sendVerification(user);
    await this.recordLogin({ user, success: true, method: 'register', meta });
    return { ...this.session(user), ...(devVerifyUrl && notInProduction() ? { devVerifyUrl } : {}) };
  }

  async login(dto: LoginDto, meta: RequestMeta = {}): Promise<LoginResult> {
    const email = dto.email.toLowerCase();
    const user = await this.userModel.findOne({ email }).select('+passwordHash');
    if (!user || user.status === UserStatus.DELETED) {
      await this.recordLogin({ email, success: false, method: 'password', reason: 'unknown_email', meta });
      throw new UnauthorizedException('Invalid email or password');
    }
    if (!user.passwordHash) {
      throw new UnauthorizedException(
        user.provider === 'email'
          ? 'This account signs in with an emailed code. Use customer sign-in instead.'
          : `This account uses ${user.provider} sign-in — use the "${user.provider}" button instead`,
      );
    }
    const ok = await bcrypt.compare(dto.password, user.passwordHash);
    if (!ok) {
      await this.recordLogin({ user, success: false, method: 'password', reason: 'bad_password', meta });
      throw new UnauthorizedException('Invalid email or password');
    }
    return this.completeFirstFactor(user, 'password', meta);
  }

  /**
   * Log in (or auto-register) a user verified by Google/Apple. From the customer sign-in page (`customerOnly`)
   * business, supplier and staff accounts are turned away to Business login, where staff take their second step.
   */
  async oauthLogin(
    profile: OAuthProfile,
    requestedRole?: Role,
    meta: RequestMeta = {},
    options: { customerOnly?: boolean; marketingEmails?: boolean } = {},
  ): Promise<LoginResult> {
    let user = await this.userModel.findOne({
      $or: [{ provider: profile.provider, providerId: profile.providerId }, { email: profile.email }],
    });
    if (user && options.customerOnly && user.role !== Role.CUSTOMER) throw new BadRequestException(CUSTOMER_LOGIN_ONLY);
    if (user) {
      // Link the social identity to an existing email account on first use
      if (!user.providerId) {
        user.provider = profile.provider;
        user.providerId = profile.providerId;
      }
      if (!user.emailVerifiedAt && profile.emailVerified) user.emailVerifiedAt = new Date();
      if (options.marketingEmails) optIn(user);
      await user.save();
    } else {
      const role = requestedRole && SIGNUP_ROLES.includes(requestedRole) ? requestedRole : Role.CUSTOMER;
      user = await this.userModel.create({
        name: profile.name || profile.email.split('@')[0],
        email: profile.email,
        provider: profile.provider,
        providerId: profile.providerId,
        role,
        emailVerifiedAt: profile.emailVerified ? new Date() : undefined,
        ...(options.marketingEmails ? { marketingEmails: true, marketingConsentAt: new Date() } : {}),
      });
      this.signedUp(profile.provider, role);
    }
    return this.completeFirstFactor(user, profile.provider, meta);
  }

  // ---- Passwordless customer sign-in ----

  /**
   * Emails a 6-digit code and a one-tap link (the same sign-in, either works once). Nobody gets an account
   * until one of them is used. Outside production the code and link come back in the response for testing.
   */
  async startEmailLogin(rawEmail: string, next?: string, marketingEmails = false) {
    const email = rawEmail.toLowerCase().trim();
    const existing = await this.userModel.findOne({ email });
    if (existing && existing.role !== Role.CUSTOMER) throw new BadRequestException(CUSTOMER_LOGIN_ONLY);

    const previous = await this.loginCodes.findOne({ email });
    if (previous && previous.sentAt.getTime() > Date.now() - LOGIN_CODE_RESEND_SECONDS * 1000) {
      throw new HttpException('We just sent a code. Please wait a few seconds before asking for another.', HttpStatus.TOO_MANY_REQUESTS);
    }

    const code = randomDigits(6);
    const token = randomToken();
    await this.loginCodes.findOneAndUpdate(
      { email },
      {
        $set: {
          codeHash: sha256(`${email}:${code}`),
          linkTokenHash: sha256(token),
          attempts: 0,
          marketingEmails: !!marketingEmails,
          sentAt: new Date(),
          expiresAt: new Date(Date.now() + LOGIN_CODE_MINUTES * 60_000),
        },
      },
      { upsert: true },
    );
    const back = safeNext(next);
    const link = siteUrl(`/login/verify?token=${token}${back ? `&next=${encodeURIComponent(back)}` : ''}`);
    await this.email.send({ to: email, template: 'login_code', vars: { code, link, minutes: LOGIN_CODE_MINUTES } });
    return {
      sent: true,
      resendAfterSeconds: LOGIN_CODE_RESEND_SECONDS,
      ...(notInProduction() ? { devCode: code, devLoginUrl: link } : {}),
    };
  }

  /** The code typed in. A few wrong tries spend it; the right one works once. */
  async verifyEmailCode(rawEmail: string, code: string, meta: RequestMeta = {}): Promise<LoginResult> {
    const email = rawEmail.toLowerCase().trim();
    // Count the try before checking it, atomically, so parallel guesses can't get past the limit
    const entry = await this.loginCodes.findOneAndUpdate(
      { email, expiresAt: { $gt: new Date() }, attempts: { $lt: LOGIN_CODE_MAX_ATTEMPTS } },
      { $inc: { attempts: 1 } },
      { new: true },
    );
    if (!entry) throw new BadRequestException('That code has expired or had too many tries. Ask for a new one.');
    if (entry.codeHash !== sha256(`${email}:${code.trim()}`)) {
      await this.recordLogin({ email, success: false, method: 'email_code', reason: 'bad_code', meta });
      const left = LOGIN_CODE_MAX_ATTEMPTS - entry.attempts;
      throw new BadRequestException(
        left > 0 ? 'That code is not right. Check the email and try again.' : 'Too many wrong tries. Ask for a new code.',
      );
    }
    const { deletedCount } = await this.loginCodes.deleteOne({ _id: entry._id });
    if (!deletedCount) throw new BadRequestException('That code was already used. Ask for a new one.');
    return this.finishEmailLogin(email, 'email_code', meta, entry.marketingEmails);
  }

  /** The link from the same email. */
  async verifyEmailLink(token: string, meta: RequestMeta = {}): Promise<LoginResult> {
    const entry = await this.loginCodes.findOneAndDelete({ linkTokenHash: sha256(token), expiresAt: { $gt: new Date() } });
    if (!entry) throw new BadRequestException('This link has expired or was already used. Ask for a new code.');
    return this.finishEmailLogin(entry.email, 'email_link', meta, entry.marketingEmails);
  }

  /**
   * The mailbox is proven: sign the customer in, creating their account the first time. Ticking "email me offers"
   * opts them in; leaving it unticked never opts an existing customer out.
   */
  private async finishEmailLogin(email: string, method: string, meta: RequestMeta, marketingEmails = false): Promise<LoginResult> {
    let user = await this.userModel.findOne({ email });
    if (user && user.role !== Role.CUSTOMER) throw new BadRequestException(CUSTOMER_LOGIN_ONLY);
    if (!user) {
      user = await this.userModel.create({
        name: email.split('@')[0],
        email,
        role: Role.CUSTOMER,
        provider: 'email',
        emailVerifiedAt: new Date(),
        ...(marketingEmails ? { marketingEmails: true, marketingConsentAt: new Date() } : {}),
      });
      this.signedUp(method, Role.CUSTOMER);
    } else if (!user.emailVerifiedAt || (marketingEmails && !user.marketingEmails)) {
      user.emailVerifiedAt ??= new Date();
      if (marketingEmails) optIn(user);
      await user.save();
    }
    return this.completeFirstFactor(user, method, meta);
  }

  private async completeFirstFactor(user: UserDocument, method: string, meta: RequestMeta): Promise<LoginResult> {
    if (user.status === UserStatus.BANNED) {
      await this.recordLogin({ user, success: false, method, reason: 'banned', meta });
      throw new ForbiddenException('This account has been suspended. Contact us if you think this is a mistake.');
    }
    if (user.status === UserStatus.DELETED) throw new UnauthorizedException('Invalid email or password');
    if (isStaff(user) && staffTwoFactorRequired()) {
      const enrolled = !!user.twoFactor?.enabled;
      const challengeToken = this.jwtService.sign(
        { sub: user.id, purpose: enrolled ? '2fa' : '2fa-setup', email: user.email, role: user.role, name: user.name },
        { expiresIn: `${CHALLENGE_MINUTES}m` },
      );
      return enrolled ? { twoFactorRequired: true, challengeToken } : { twoFactorSetupRequired: true, challengeToken };
    }
    const smsPhone = user.smsTwoFactor?.enabled ? user.smsTwoFactor.phone : undefined;
    if (BUSINESS_ROLES.includes(user.role) && smsPhone) {
      const devCode = await this.sendSmsCode(user, smsPhone);
      const challengeToken = this.jwtService.sign(
        { sub: user.id, purpose: 'sms-2fa', email: user.email, role: user.role, name: user.name },
        { expiresIn: `${CHALLENGE_MINUTES}m` },
      );
      return { twoFactorRequired: true, method: 'sms', challengeToken, phoneHint: phoneHint(smsPhone), ...(devCode ? { devCode } : {}) };
    }
    await this.recordLogin({ user, success: true, method, meta });
    return this.session(user);
  }

  // ---- Business sign-in codes by text (optional) ----

  /** Texts a code through Twilio Verify. Without Twilio (never in production) returns the code for testing. */
  private async sendSmsCode(user: UserDocument, phone: string): Promise<string | undefined> {
    const start = await this.phoneVerification.start(phone, 'sms');
    await this.userModel.updateOne(
      { _id: user._id },
      start.codeHash ? { $set: { 'smsTwoFactor.mockCodeHash': start.codeHash } } : { $unset: { 'smsTwoFactor.mockCodeHash': 1 } },
    );
    return notInProduction() ? start.devCode : undefined;
  }

  async smsTwoFactorVerify(challengeToken: string, code: string, meta: RequestMeta = {}) {
    const user = await this.challengeUser(challengeToken, 'sms-2fa');
    const phone = user.smsTwoFactor?.enabled ? user.smsTwoFactor.phone : undefined;
    if (!phone) throw new BadRequestException('Sign-in codes by text are not set up. Please log in again.');
    if (!(await this.phoneVerification.check(phone, code.trim(), user.smsTwoFactor.mockCodeHash))) {
      await this.recordLogin({ user, success: false, method: 'sms', reason: 'bad_sms_code', meta });
      throw new UnauthorizedException('That code is not right');
    }
    user.set('smsTwoFactor.mockCodeHash', undefined);
    await user.save();
    await this.recordLogin({ user, success: true, method: 'sms', meta });
    return this.session(user, { mfa: true });
  }

  async smsTwoFactorResend(challengeToken: string) {
    const user = await this.challengeUser(challengeToken, 'sms-2fa');
    const phone = user.smsTwoFactor?.enabled ? user.smsTwoFactor.phone : undefined;
    if (!phone) throw new BadRequestException('Sign-in codes by text are not set up. Please log in again.');
    const devCode = await this.sendSmsCode(user, phone);
    return { sent: true, phoneHint: phoneHint(phone), ...(devCode ? { devCode } : {}) };
  }

  /** Set-up, step one: text a code to the number being added. */
  async smsTwoFactorStart(userId: string, rawPhone: string) {
    const user = await this.userModel.findById(userId);
    if (!user) throw new NotFoundException('User not found');
    if (!BUSINESS_ROLES.includes(user.role)) throw new ForbiddenException('Sign-in codes by text are for business accounts');
    const phone = normaliseUkPhone(rawPhone);
    if (!phone) throw new BadRequestException('Enter a UK mobile number, e.g. 07700 900123');
    user.set('smsTwoFactor.pendingPhone', phone);
    await user.save();
    const devCode = await this.sendSmsCode(user, phone);
    return { sent: true, phoneHint: phoneHint(phone), ...(devCode ? { devCode } : {}) };
  }

  /** Set-up, step two: the code proves the number; from now on every sign-in asks for one. */
  async smsTwoFactorEnable(userId: string, code: string) {
    const user = await this.userModel.findById(userId).select('+smsTwoFactor.mockCodeHash');
    const phone = user?.smsTwoFactor?.pendingPhone;
    if (!user || !phone) throw new BadRequestException('Start again by entering your mobile number');
    if (!(await this.phoneVerification.check(phone, code.trim(), user.smsTwoFactor.mockCodeHash))) {
      throw new BadRequestException('That code is not right');
    }
    user.set('smsTwoFactor', { enabled: true, phone, enrolledAt: new Date() });
    await user.save();
    return this.publicUser(user);
  }

  /** Turning it off needs the password (when the account has one), so a borrowed session can't do it. */
  async smsTwoFactorDisable(userId: string, password?: string) {
    const user = await this.userModel.findById(userId).select('+passwordHash');
    if (!user) throw new NotFoundException('User not found');
    if (user.passwordHash && !(password && (await bcrypt.compare(password, user.passwordHash)))) {
      throw new UnauthorizedException('That password is not right');
    }
    user.set('smsTwoFactor', { enabled: false });
    await user.save();
    return this.publicUser(user);
  }

  // ---- Staff two-factor sign-in ----

  private async challengeUser(challengeToken: string, purpose: '2fa' | '2fa-setup' | 'sms-2fa') {
    let payload: TokenPayload;
    try {
      payload = this.jwtService.verify<TokenPayload>(challengeToken);
    } catch {
      throw new UnauthorizedException('Your sign-in has timed out. Please log in again.');
    }
    if (payload.purpose !== purpose) throw new UnauthorizedException('Please log in again.');
    const user = await this.userModel.findById(payload.sub).select('+twoFactor.secretEnc +twoFactor.pendingSecretEnc +twoFactor.lastStep +smsTwoFactor.mockCodeHash');
    if (!user || user.status !== UserStatus.ACTIVE) throw new UnauthorizedException('Please log in again.');
    return user;
  }

  async twoFactorSetup(challengeToken: string) {
    const user = await this.challengeUser(challengeToken, '2fa-setup');
    if (user.twoFactor?.enabled) throw new BadRequestException('Two-factor sign-in is already set up');
    const secret = generateTotpSecret();
    user.set('twoFactor.pendingSecretEnc', encryptSecret(secret));
    await user.save();
    const settings = await this.settings.get();
    const url = otpauthUrl(secret, user.email, settings.siteName || 'TruOffers');
    return { secret, otpauthUrl: url, qrCode: await QRCode.toDataURL(url, { width: 240, margin: 1 }) };
  }

  async twoFactorEnable(challengeToken: string, code: string, meta: RequestMeta = {}) {
    const user = await this.challengeUser(challengeToken, '2fa-setup');
    const secret = decryptSecret(user.twoFactor?.pendingSecretEnc);
    if (!secret) throw new BadRequestException('Start the set-up again');
    const step = verifyTotp(secret, code.trim());
    if (step === null) {
      await this.recordLogin({ user, success: false, method: '2fa', reason: 'bad_2fa_code', meta });
      throw new BadRequestException('That code is not right. Check the time on your phone and try again.');
    }
    user.set('twoFactor', { enabled: true, secretEnc: encryptSecret(secret), enrolledAt: new Date(), lastStep: step });
    await user.save();
    await this.recordLogin({ user, success: true, method: '2fa', meta });
    return this.session(user, { mfa: true });
  }

  async twoFactorVerify(challengeToken: string, code: string, meta: RequestMeta = {}) {
    const user = await this.challengeUser(challengeToken, '2fa');
    const secret = decryptSecret(user.twoFactor?.secretEnc);
    if (!user.twoFactor?.enabled || !secret) throw new BadRequestException('Two-factor sign-in is not set up');
    const step = verifyTotp(secret, code.trim(), Date.now(), user.twoFactor.lastStep ?? -1);
    if (step === null) {
      await this.recordLogin({ user, success: false, method: '2fa', reason: 'bad_2fa_code', meta });
      throw new UnauthorizedException('That code is not right');
    }
    user.set('twoFactor.lastStep', step);
    await user.save();
    await this.recordLogin({ user, success: true, method: '2fa', meta });
    return this.session(user, { mfa: true });
  }

  /** A super admin clears someone's authenticator; they enrol again at their next login. */
  async resetTwoFactor(userId: string) {
    const user = await this.userModel.findById(userId);
    if (!user) throw new NotFoundException('User not found');
    user.set('twoFactor', { enabled: false });
    user.sessionsValidAfter = new Date();
    await user.save();
    this.strategy.forget(userId);
  }

  // ---- Email verification ----

  /** Sends the verification email; returns the link outside production so the flow can be tested. */
  async sendVerification(user: UserDocument): Promise<string | undefined> {
    if (user.emailVerifiedAt) return undefined;
    const token = randomToken();
    user.set({ emailVerifyTokenHash: sha256(token), emailVerifyExpires: new Date(Date.now() + EMAIL_TOKEN_HOURS * 3600_000) });
    await user.save();
    const link = siteUrl(`/verify-email?token=${token}`);
    await this.email.send({ to: user.email, template: 'email_verification', vars: { name: user.name.split(' ')[0], link } });
    return link;
  }

  async resendVerification(userId: string) {
    const user = await this.userModel.findById(userId);
    if (!user) throw new NotFoundException('User not found');
    if (user.emailVerifiedAt) return { alreadyVerified: true };
    const link = await this.sendVerification(user);
    return { sent: true, ...(link && notInProduction() ? { devVerifyUrl: link } : {}) };
  }

  async verifyEmail(token: string) {
    const user = await this.userModel
      .findOne({ emailVerifyTokenHash: sha256(token), emailVerifyExpires: { $gt: new Date() } })
      .select('+emailVerifyTokenHash');
    if (!user) throw new BadRequestException('This link has expired or was already used. Request a new one from your account.');
    user.set({ emailVerifiedAt: new Date(), emailVerifyTokenHash: undefined, emailVerifyExpires: undefined });
    await user.save();
    return { verified: true, email: user.email };
  }

  // ---- Password reset ----

  /** Always answers the same way, so it can't be used to find out who has an account. */
  async forgotPassword(email: string) {
    const user = await this.userModel.findOne({ email: email.toLowerCase(), status: UserStatus.ACTIVE });
    let devResetUrl: string | undefined;
    if (user) devResetUrl = (await this.createResetLink(user, true)).link;
    return { sent: true, ...(devResetUrl && notInProduction() ? { devResetUrl } : {}) };
  }

  /**
   * A reset link (emailed unless `send` is false, e.g. when an admin copies it for the user). `emailStatus` is the
   * email's outcome (sent, logged, disabled or failed) when it was emailed. `minutes` is how long the link works
   * (staff invites last longer than a password reset).
   */
  async createResetLink(user: UserDocument, send: boolean, minutes = RESET_TOKEN_MINUTES): Promise<{ link: string; emailStatus?: string }> {
    const token = randomToken();
    user.set({ passwordResetTokenHash: sha256(token), passwordResetExpires: new Date(Date.now() + minutes * 60_000) });
    await user.save();
    const link = siteUrl(`/reset-password?token=${token}`);
    if (!send) return { link };
    const { status } = await this.email.send({ to: user.email, template: 'password_reset', vars: { name: user.name.split(' ')[0], link } });
    return { link, emailStatus: status };
  }

  async resetPassword(token: string, password: string, meta: RequestMeta = {}) {
    const user = await this.userModel
      .findOne({ passwordResetTokenHash: sha256(token), passwordResetExpires: { $gt: new Date() } })
      .select('+passwordResetTokenHash');
    if (!user) throw new BadRequestException('This link has expired or was already used. Ask for a new one.');
    if (user.status !== UserStatus.ACTIVE) throw new ForbiddenException('This account is not active');
    user.set({
      passwordHash: await bcrypt.hash(password, 10),
      passwordResetTokenHash: undefined,
      passwordResetExpires: undefined,
      // Following the link proves the user can read the mailbox
      emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
      // Every other session ends
      sessionsValidAfter: new Date(),
    });
    await user.save();
    this.strategy.forget(user.id);
    return this.completeFirstFactor(user, 'password_reset', meta);
  }

  // ---- Sessions ----

  async me(userId: string, impersonatedBy?: string) {
    const user = await this.userModel.findById(userId);
    if (!user) throw new NotFoundException('User not found');
    return { ...this.publicUser(user), ...(impersonatedBy ? { impersonatedBy } : {}) };
  }

  /** Spec: "impersonate (view as business, logged)". A short, read-only session as the business's owner. */
  async impersonationToken(adminId: string, targetUserId: string) {
    const target = await this.userModel.findById(targetUserId);
    if (!target || target.status !== UserStatus.ACTIVE) throw new NotFoundException('That owner account is not active');
    if (isStaff(target)) throw new ForbiddenException('Staff accounts cannot be viewed as');
    const accessToken = this.jwtService.sign(
      { sub: target.id, email: target.email, role: target.role, name: target.name, imp: adminId },
      { expiresIn: `${IMPERSONATION_MINUTES}m` },
    );
    return { accessToken, user: { ...this.publicUser(target), impersonatedBy: adminId }, expiresInMinutes: IMPERSONATION_MINUTES };
  }

  /** A fresh session for a signed-in customer. Bans, deletions and "sign out everywhere" were checked with the token. */
  async renewCustomerSession(current: AuthUser) {
    if (current.impersonatedBy || current.role !== Role.CUSTOMER) throw new ForbiddenException('Only customer sessions can be renewed');
    const user = await this.userModel.findById(current.userId);
    if (!user || user.status !== UserStatus.ACTIVE) throw new UnauthorizedException('Your session has ended. Please log in again.');
    return this.session(user);
  }

  session(user: UserDocument, extra: { mfa?: boolean } = {}) {
    const payload: TokenPayload = { sub: user.id, email: user.email, role: user.role, name: user.name, ...extra };
    void this.userModel.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } }).exec();
    return { accessToken: this.jwtService.sign(payload), user: this.publicUser(user) };
  }

  publicUser(user: UserDocument) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      postcode: user.postcode,
      emailVerified: !!user.emailVerifiedAt,
      twoFactorEnabled: !!user.twoFactor?.enabled,
      smsTwoFactor: user.smsTwoFactor?.enabled ? { enabled: true, phoneHint: phoneHint(user.smsTwoFactor.phone) } : { enabled: false },
      capabilities: capabilitiesOf(user.role),
      favouriteCuisines: user.favouriteCuisines,
      savedOffers: user.savedOffers,
      followedBusinesses: user.followedBusinesses,
      offerAlerts: user.offerAlerts,
      offerAlertsSms: !!(user.offerAlertsSms && user.offerAlertPhone),
      offerAlertPhoneHint: user.offerAlertPhone ? `•••• ${user.offerAlertPhone.slice(-3)}` : null,
      marketingEmails: !!user.marketingEmails,
      marketingSms: !!user.marketingSms,
      localDeals: !!user.localDeals,
    };
  }

  async recordLogin(input: { user?: UserDocument; email?: string; success: boolean; method: string; reason?: string; meta: RequestMeta }) {
    await this.loginEvents
      .create({
        userId: input.user?._id,
        email: input.user?.email ?? input.email,
        success: input.success,
        method: input.method,
        reason: input.reason,
        ip: input.meta.ip,
        userAgent: input.meta.userAgent?.slice(0, 300),
      })
      .catch(() => undefined);
  }

  loginHistory(userId: string, limit = 50) {
    return this.loginEvents
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
  }
}
