import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuthService, RequestMeta } from '../auth/auth.service';
import { BillingService } from '../billing/billing.service';
import { BusinessesService } from '../businesses/businesses.service';
import { requireTown } from '../common/towns';
import { CreateBusinessDto } from '../businesses/businesses.dto';
import { ClaimsService } from '../claims/claims.service';
import { canReceiveTexts, normaliseUkPhone } from '../common/business-identity';
import { AuthUser } from '../common/decorators';
import { BusinessMemberRole, CLAIMABLE_BUSINESS_STATUSES, isVerifiedLevel, Role } from '../common/enums';
import { FoodbellVerificationService } from '../foodbell/foodbell-verification.service';
import { isStaff } from '../common/permissions';
import { randomToken, sha256 } from '../platform/crypto';
import { PhoneVerificationService } from '../platform/phone-verification.service';
import { RecaptchaService } from '../platform/recaptcha.service';
import { Business, BusinessDocument } from '../schemas/business.schema';
import { Onboarding, OnboardingDocument, OnboardingFoodbell } from '../schemas/onboarding.schema';
import { User, UserDocument } from '../schemas/user.schema';
import { OnboardingAccountDto, OnboardingBusinessDto, OnboardingSendDto } from './onboarding.dto';

const DRAFT_DAYS = 14;
// The same limits as the phone check on a claim
const CODE_MINUTES = 10;
const MAX_CODE_ATTEMPTS = 3;
const MAX_CODE_SENDS = 5;
const RESEND_SECONDS = 30;
// Across every sign-up, so nobody can use the form to bombard one shop with texts and calls
const MAX_SENDS_PER_LINE_PER_DAY = 8;

export type OnboardingStep = 'business' | 'phone' | 'account' | 'plan' | 'done';

const notInProduction = () => process.env.NODE_ENV !== 'production';
const lastDigits = (phone?: string | null) => (phone ? `•••• ${phone.slice(-4)}` : null);

/**
 * Business sign-up (claim flow): find your takeaway or add it, prove the shop line by SMS or call, create the
 * account, choose a plan. Steps 1 and 2 happen before there is an account, so progress is kept here under a
 * secret token; step 3 opens the real claim (ClaimsService.openVerifiedClaim) and makes the person the owner
 * at level 1. Further evidence and the moderator's review carry on from the dashboard, as before.
 *
 * A takeaway that is a verified Foodbell store skips that: the code goes to the number Foodbell has on file, and
 * the account comes out verified, with the store connected (FoodbellVerificationService).
 */
@Injectable()
export class OnboardingService {
  constructor(
    @InjectModel(Onboarding.name) private readonly drafts: Model<OnboardingDocument>,
    @InjectModel(Business.name) private readonly businesses: Model<BusinessDocument>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    private readonly businessesService: BusinessesService,
    private readonly claims: ClaimsService,
    private readonly auth: AuthService,
    private readonly billing: BillingService,
    private readonly phone: PhoneVerificationService,
    private readonly recaptcha: RecaptchaService,
    private readonly foodbell: FoodbellVerificationService,
  ) {}

  // -------------------------------------------------------------------------------------------------
  // Reading
  // -------------------------------------------------------------------------------------------------

  private async load(token: string) {
    const draft =
      token && token.length >= 20
        ? await this.drafts.findOne({ tokenHash: sha256(token), expiresAt: { $gt: new Date() } }).select('+phoneCheck.codeHash')
        : null;
    if (!draft) throw new NotFoundException({ message: 'This sign-up has expired. Please start again.', code: 'onboarding_expired' });
    return draft;
  }

  private touch(draft: OnboardingDocument) {
    draft.expiresAt = new Date(Date.now() + DRAFT_DAYS * 24 * 3600_000);
  }

  step(draft: OnboardingDocument): OnboardingStep {
    if (!draft.businessId && !draft.newBusiness) return 'business';
    if (!draft.phoneCheck?.passedAt) return 'phone';
    if (!draft.claimId) return 'account';
    return draft.completedAt ? 'done' : 'plan';
  }

  async view(draft: OnboardingDocument) {
    let business: Record<string, unknown> | null = null;
    let target: string | null = null;
    let verified = false;
    if (draft.businessId) {
      const b = await this.businesses.findById(draft.businessId).select('name slug address town postcode phone verificationLevel members').lean();
      if (b) {
        target = normaliseUkPhone(b.phone);
        verified = !!draft.claimId && isVerifiedLevel(b.verificationLevel);
        business = {
          _id: b._id,
          name: b.name,
          slug: b.slug,
          address: b.address,
          town: b.town,
          postcode: b.postcode,
          verificationLevel: b.verificationLevel,
          hasOwner: b.members.some((m) => m.role === BusinessMemberRole.OWNER),
          isNew: !!draft.addsListing,
        };
      }
    } else if (draft.newBusiness) {
      const n = draft.newBusiness as unknown as CreateBusinessDto;
      target = normaliseUkPhone(n.phone);
      business = { name: n.name, address: n.address, town: n.town, postcode: n.postcode, isNew: true };
    }
    const check = draft.phoneCheck;
    return {
      step: this.step(draft),
      business,
      // A verified Foodbell store: the code can go to the owner's number there, and finishes the verification
      foodbell: draft.foodbell ? { storeName: draft.foodbell.name, phoneHint: lastDigits(draft.foodbell.verificationPhone), canText: canReceiveTexts(draft.foodbell.verificationPhone) } : null,
      codeTo: draft.codeTo ?? null,
      verified,
      // Personal details, so only once the person has answered the owner's phone
      prefill: draft.codeTo === 'foodbell' && check?.passedAt && !draft.claimId ? { name: draft.foodbell?.ownerName ?? '', email: draft.foodbell?.ownerEmail ?? '' } : null,
      phoneCheck: {
        phoneHint: lastDigits(target ?? (draft.codeTo === 'shop' ? check?.phone : null)),
        // False for a landline: the page offers the call first
        canText: canReceiveTexts(target ?? (draft.codeTo === 'shop' ? check?.phone : null)),
        channel: check?.channel,
        sentAt: check?.sentAt,
        expiresAt: check?.expiresAt,
        attemptsLeft: Math.max(0, MAX_CODE_ATTEMPTS - (check?.attempts ?? 0)),
        sendsLeft: Math.max(0, MAX_CODE_SENDS - (check?.sends ?? 0)),
        passedAt: check?.passedAt,
      },
      claimId: draft.claimId,
      planKey: draft.planKey,
      completedAt: draft.completedAt,
      expiresAt: draft.expiresAt,
    };
  }

  async get(token: string) {
    return this.view(await this.load(token));
  }

  // -------------------------------------------------------------------------------------------------
  // Step 1: which takeaway
  // -------------------------------------------------------------------------------------------------

  /** Starts a sign-up (no token) or changes the takeaway on one that hasn't passed the phone check. */
  async chooseBusiness(token: string | null, dto: OnboardingBusinessDto, user?: AuthUser) {
    const draft = token ? await this.load(token) : null;
    this.assertCanChoose(draft);

    let businessId: Types.ObjectId | undefined;
    let newBusiness: CreateBusinessDto | undefined;
    let foodbell: OnboardingFoodbell | null = null;
    if (dto.businessId) {
      const business = await this.businesses.findById(dto.businessId);
      if (!business || !CLAIMABLE_BUSINESS_STATUSES.includes(business.status)) throw new NotFoundException('Business not found');
      if (user && business.members.some((m) => String(m.userId) === user.userId && m.role === BusinessMemberRole.OWNER) && business.verificationLevel >= 2) {
        throw new ConflictException('You already manage this business');
      }
      // Someone else running it makes this a dispute, which a person settles on the usual evidence
      const taken = business.members.some((m) => m.role === BusinessMemberRole.OWNER && String(m.userId) !== user?.userId);
      foodbell = taken ? null : await this.foodbell.match(business);
      if (!foodbell && !normaliseUkPhone(business.phone)) {
        throw new BadRequestException({
          message: 'This listing has no valid phone number, so we can’t send a code to the shop. Please contact us to claim it.',
          code: 'no_listing_phone',
        });
      }
      businessId = business._id;
    } else if (dto.business) {
      if (!normaliseUkPhone(dto.business.phone)) {
        throw new BadRequestException('Enter the shop’s UK phone number: we send a code to it to prove the line is yours.');
      }
      await requireTown(dto.business.town, dto.business.postcode);
      const duplicates = await this.businessesService.possibleDuplicates(dto.business);
      if (duplicates.length && !dto.confirmNotDuplicate) {
        throw new ConflictException({ message: 'This takeaway may already be listed', code: 'possible_duplicates', duplicates });
      }
      newBusiness = { ...dto.business };
      foodbell = await this.foodbell.match(dto.business);
    } else {
      throw new BadRequestException('Choose your takeaway, or add it');
    }
    return this.saveChoice(draft, { businessId, newBusiness, foodbell });
  }

  /** The same step for a Foodbell customer: Foodbell knows the shop, so there is nothing to type in again. */
  async chooseFoodbellStore(token: string | null, store: string) {
    const draft = token ? await this.load(token) : null;
    this.assertCanChoose(draft);
    const { match, details, listing } = await this.foodbell.findStore(store);
    if (listing && (!CLAIMABLE_BUSINESS_STATUSES.includes(listing.status) || listing.members.some((m) => m.role === BusinessMemberRole.OWNER))) {
      throw new ConflictException({ message: `${listing.name} already has an account on TruOffers. Sign in to manage it, or contact us if that wasn’t you.`, code: 'already_managed' });
    }
    return this.saveChoice(draft, listing ? { businessId: listing._id, foodbell: match } : { newBusiness: details, foodbell: match });
  }

  private assertCanChoose(draft: OnboardingDocument | null) {
    if (draft?.phoneCheck?.passedAt) throw new BadRequestException('The shop phone is already checked. Start a new sign-up to choose another takeaway.');
  }

  private async saveChoice(draft: OnboardingDocument | null, choice: { businessId?: Types.ObjectId; newBusiness?: CreateBusinessDto; foodbell: OnboardingFoodbell | null }) {
    const { businessId, newBusiness } = choice;
    const fresh = draft ? null : randomToken();
    const target = draft ?? new this.drafts({ tokenHash: sha256(fresh!) });
    target.set({ businessId, newBusiness, addsListing: !!newBusiness, phoneCheck: {} });
    // Mongoose keeps undefined paths; clear the other kind of choice explicitly
    if (!businessId) target.set('businessId', undefined);
    if (!newBusiness) target.set('newBusiness', undefined);
    target.set('foodbell', choice.foodbell ?? undefined);
    target.set('codeTo', undefined);
    this.touch(target);
    await target.save();
    return { ...(fresh ? { token: fresh } : {}), ...(await this.view(target)) };
  }

  // -------------------------------------------------------------------------------------------------
  // Step 2: the code to the shop line
  // -------------------------------------------------------------------------------------------------

  private async shopLine(draft: OnboardingDocument): Promise<string> {
    if (draft.businessId) {
      const business = await this.businesses.findById(draft.businessId).select('phone').lean();
      const phone = normaliseUkPhone(business?.phone);
      if (!phone) throw new BadRequestException({ message: 'This listing has no valid phone number. Please contact us to claim it.', code: 'no_listing_phone' });
      return phone;
    }
    const phone = normaliseUkPhone((draft.newBusiness as unknown as CreateBusinessDto | undefined)?.phone);
    if (!phone) throw new BadRequestException('Choose your takeaway first');
    return phone;
  }

  /** The number on file at Foodbell, asked for again as it may have changed since the takeaway was chosen. */
  private async foodbellLine(draft: OnboardingDocument): Promise<string> {
    const takeaway = draft.businessId
      ? await this.businesses.findById(draft.businessId).select('name postcode phone').lean()
      : (draft.newBusiness as unknown as CreateBusinessDto | undefined);
    if (!takeaway || !draft.foodbell) throw new BadRequestException('This takeaway can’t be verified through Foodbell. Use the shop phone instead.');
    draft.foodbell = await this.foodbell.confirm(takeaway, draft.foodbell.storeId);
    return draft.foodbell.verificationPhone;
  }

  async sendCode(token: string, { channel, recaptchaToken, to }: OnboardingSendDto, ip: string | undefined, user?: AuthUser) {
    const draft = await this.load(token);
    if (this.step(draft) !== 'phone') throw new BadRequestException(draft.phoneCheck?.passedAt ? 'The shop phone is already checked' : 'Choose your takeaway first');
    if (!user && !(await this.recaptcha.verify(recaptchaToken, ip))) throw new BadRequestException('Please complete the “I’m not a robot” check');
    const codeTo = to ?? (draft.foodbell ? 'foodbell' : 'shop');
    const phone = codeTo === 'foodbell' ? await this.foodbellLine(draft) : await this.shopLine(draft);
    const check = draft.phoneCheck ?? {};
    if ((check.sends ?? 0) >= MAX_CODE_SENDS) throw new BadRequestException('Too many codes sent. Please contact us and we’ll help you claim it.');
    if (check.sentAt && Date.now() - check.sentAt.getTime() < RESEND_SECONDS * 1000) {
      throw new HttpException(`Please wait ${RESEND_SECONDS} seconds before asking for another code`, HttpStatus.TOO_MANY_REQUESTS);
    }
    const [today] = await this.drafts.aggregate<{ sends: number }>([
      { $match: { 'phoneCheck.phone': phone, 'phoneCheck.sentAt': { $gt: new Date(Date.now() - 24 * 3600_000) } } },
      { $group: { _id: null, sends: { $sum: '$phoneCheck.sends' } } },
    ]);
    if ((today?.sends ?? 0) >= MAX_SENDS_PER_LINE_PER_DAY) {
      throw new HttpException('This number has had several codes today. Please try again tomorrow, or contact us.', HttpStatus.TOO_MANY_REQUESTS);
    }

    const started = await this.phone.start(phone, channel);
    draft.set('codeTo', codeTo);
    draft.set('phoneCheck', {
      phone,
      channel,
      mode: started.mode,
      codeHash: started.codeHash,
      sentAt: new Date(),
      expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000),
      attempts: 0,
      sends: (check.sends ?? 0) + 1,
    });
    this.touch(draft);
    await draft.save();
    return {
      sent: true,
      channel,
      codeTo,
      phoneHint: lastDigits(phone),
      expiresAt: draft.phoneCheck.expiresAt,
      ...(started.devCode && notInProduction() ? { devCode: started.devCode } : {}),
    };
  }

  async verifyCode(token: string, code: string) {
    const draft = await this.load(token);
    if (draft.phoneCheck?.passedAt) return this.view(draft);
    const check = draft.phoneCheck;
    if (!check?.sentAt || !check.phone) throw new BadRequestException('Send a code first');
    if (check.expiresAt && check.expiresAt < new Date()) throw new BadRequestException('The code has expired. Send a new one.');
    if ((check.attempts ?? 0) >= MAX_CODE_ATTEMPTS) throw new BadRequestException('Too many wrong codes. Send a new one.');
    const ok = await this.phone.check(check.phone, code.trim(), check.mode === 'mock' ? check.codeHash : undefined);
    if (!ok) {
      draft.set('phoneCheck.attempts', (check.attempts ?? 0) + 1);
      await draft.save();
      const left = MAX_CODE_ATTEMPTS - draft.phoneCheck.attempts;
      throw new BadRequestException(left > 0 ? `That code is not right. ${left} attempt${left === 1 ? '' : 's'} left.` : 'Too many wrong codes. Send a new one.');
    }
    draft.set({ 'phoneCheck.passedAt': new Date(), 'phoneCheck.codeHash': undefined });
    this.touch(draft);
    await draft.save();
    return this.view(draft);
  }

  // -------------------------------------------------------------------------------------------------
  // Step 3: the account
  // -------------------------------------------------------------------------------------------------

  /** Someone new: create the business owner account, then open the claim with the phone check done. */
  async createAccount(token: string, dto: OnboardingAccountDto, meta: RequestMeta) {
    const draft = await this.load(token);
    if (this.step(draft) !== 'account') throw new BadRequestException('Finish the phone check first');
    if (await this.users.exists({ email: dto.email.toLowerCase() })) {
      throw new ConflictException({ message: 'You already have an account with this email. Sign in to carry on.', code: 'account_exists' });
    }
    const session = await this.auth.register(
      { name: dto.name, email: dto.email, password: dto.password, role: Role.BUSINESS_OWNER, marketingEmails: dto.marketingEmails },
      meta,
    );
    const user: AuthUser = { userId: session.user.id, email: session.user.email, role: session.user.role as Role, name: session.user.name };
    await this.openClaim(draft, user);
    return { ...session, onboarding: await this.view(draft) };
  }

  /** Someone already signed in: the claim goes on their account. */
  async attach(token: string, user: AuthUser) {
    const draft = await this.load(token);
    if (draft.claimId && String(draft.userId) === user.userId) return this.view(draft);
    if (this.step(draft) !== 'account') throw new BadRequestException('Finish the phone check first');
    if (user.impersonatedBy) throw new ForbiddenException('Not while viewing as a business');
    if (isStaff(user)) throw new ForbiddenException('Staff accounts can’t claim a takeaway. Sign out and use a business account.');
    if (user.role === Role.SUPPLIER) throw new ForbiddenException('Supplier accounts can’t claim a takeaway. Sign out and create a takeaway account.');
    await this.openClaim(draft, user);
    // A new role (customer → owner) is in the account now; the session picks it up on the next /auth/me
    return this.view(draft);
  }

  private async openClaim(draft: OnboardingDocument, user: AuthUser) {
    const claim = await this.claims.openVerifiedClaim(
      {
        businessId: draft.businessId,
        newBusiness: draft.newBusiness as unknown as CreateBusinessDto | undefined,
        phoneCheck: {
          phone: draft.phoneCheck.phone,
          channel: draft.phoneCheck.channel,
          mode: draft.phoneCheck.mode,
          sentAt: draft.phoneCheck.sentAt,
          sends: draft.phoneCheck.sends,
          passedAt: draft.phoneCheck.passedAt,
        },
        foodbell: draft.codeTo === 'foodbell' ? draft.foodbell : undefined,
      },
      user,
    );
    draft.set({ userId: claim.userId, claimId: claim._id, businessId: claim.businessId, newBusiness: undefined });
    this.touch(draft);
    await draft.save();
    // Does nothing when the code went to the shop line
    await this.foodbell.finish(claim, user);
  }

  // -------------------------------------------------------------------------------------------------
  // Step 4: the plan
  // -------------------------------------------------------------------------------------------------

  /**
   * Records the plan. Paid plans can only be bought once the business is verified (BillingService), so a paid choice
   * is kept on the business and offered at checkout from then on.
   */
  async choosePlan(token: string, planKey: string, user: AuthUser) {
    const draft = await this.load(token);
    if (!draft.claimId || String(draft.userId) !== user.userId) throw new ForbiddenException('Sign in with the account that made this sign-up');
    const plans = await this.billing.publicPlans('takeaway');
    const plan = plans.find((p) => p.key === planKey);
    if (!plan) throw new BadRequestException('Choose one of the plans shown');
    const paid = plan.monthlyPrice > 0;
    await this.businesses.updateOne({ _id: draft.businessId }, paid ? { $set: { plannedPlanKey: plan.key } } : { $unset: { plannedPlanKey: 1 } });
    draft.set({ planKey: plan.key, completedAt: new Date() });
    this.touch(draft);
    await draft.save();
    return this.view(draft);
  }
}
