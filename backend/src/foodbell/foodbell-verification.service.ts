import { BadRequestException, HttpException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { CreateBusinessDto } from '../businesses/businesses.dto';
import { ClaimsAdminService } from '../claims/claims-admin.service';
import { ClaimsService } from '../claims/claims.service';
import { sameTakeaway, TakeawayDetails } from '../claims/same-takeaway';
import { canonicalUkPostcode, canReceiveTexts, normaliseUkPhone, normaliseWebsiteHost } from '../common/business-identity';
import { AuthUser } from '../common/decorators';
import { BusinessMemberRole, BusinessStatus, ClaimKind, ClaimStatus } from '../common/enums';
import { normaliseUrl } from '../common/order-link';
import { OtpChannel } from '../platform/phone-verification.service';
import { BusinessDocument } from '../schemas/business.schema';
import { ClaimDocument } from '../schemas/claim.schema';
import { OnboardingFoodbell } from '../schemas/onboarding.schema';
import { FoodbellStore } from './foodbell.mapping';
import { FoodbellService } from './foodbell.service';

const EDITABLE = [ClaimStatus.DRAFT, ClaimStatus.PENDING, ClaimStatus.INFO_REQUESTED];
const text = (value: string | null | undefined, max: number) => value?.trim().slice(0, max) || undefined;

/**
 * Verification for takeaways that already run on Foodbell: a code to the phone number Foodbell has on file, and
 * that's it. No second set of details, no evidence, no moderator. Foodbell says which store it is, that it has
 * verified the owner, and which number to use; the code proves the person here is that owner.
 *
 * Used by business sign-up (OnboardingService) and by claims already open in the dashboard. Everything falls back
 * to the ordinary shop-phone route when Foodbell has no such store or can't be reached.
 */
@Injectable()
export class FoodbellVerificationService {
  private readonly logger = new Logger(FoodbellVerificationService.name);

  constructor(
    private readonly foodbell: FoodbellService,
    private readonly claims: ClaimsService,
    private readonly claimsAdmin: ClaimsAdminService,
  ) {}

  // ---------------------------------------------------------------------------------------------------
  // Finding the store
  // ---------------------------------------------------------------------------------------------------

  private toMatch(store: FoodbellStore): OnboardingFoodbell | null {
    const verificationPhone = normaliseUkPhone(store.verificationPhone);
    if (store.verified !== true || !verificationPhone) return null;
    return {
      storeId: store.id,
      name: store.name,
      postcode: store.postcode ?? undefined,
      phone: store.phone ?? undefined,
      verificationPhone,
      ownerName: text(store.ownerName, 80),
      ownerEmail: store.ownerEmail?.includes('@') ? store.ownerEmail.trim().toLowerCase() : undefined,
    };
  }

  /**
   * The verified Foodbell store that is this takeaway (that very store, when its id is given), or null. Throws when
   * Foodbell can't be asked.
   */
  private async find(takeaway: TakeawayDetails, storeId?: string): Promise<OnboardingFoodbell | null> {
    if (!canonicalUkPostcode(takeaway.postcode)) return null;
    const stores = await this.foodbell.lookup({
      phone: normaliseUkPhone(takeaway.phone) ?? undefined,
      postcode: canonicalUkPostcode(takeaway.postcode)!,
      name: takeaway.name ?? undefined,
    });
    const matches = stores.filter((s) => (!storeId || s.id === storeId) && sameTakeaway(s, takeaway)).flatMap((s) => this.toMatch(s) ?? []);
    // Two stores that fit equally well: nobody is there to tell them apart
    return matches.length === 1 ? matches[0] : null;
  }

  /** The same, as an offer on a page that works without it: null when Foodbell can't be asked. */
  async match(takeaway: TakeawayDetails): Promise<OnboardingFoodbell | null> {
    if (!(await this.foodbell.verificationEnabled())) return null;
    return this.find(takeaway).catch((err: Error) => {
      this.logger.warn(`Foodbell lookup failed: ${err.message}`);
      return null;
    });
  }

  /** Asked again right before a code goes out, as the number or the store's standing may have changed. */
  async confirm(takeaway: TakeawayDetails, storeId?: string): Promise<OnboardingFoodbell> {
    if (!(await this.foodbell.verificationEnabled())) throw new BadRequestException('Verifying through Foodbell isn’t available right now. Use the shop phone instead.');
    const match = await this.find(takeaway, storeId).catch((err) => {
      this.logger.warn(`Foodbell lookup failed: ${(err as Error).message}`);
      throw new ServiceUnavailableException('We couldn’t reach Foodbell. Try again in a minute, or use the shop phone instead.');
    });
    if (!match) {
      throw new BadRequestException({ message: 'We couldn’t confirm this takeaway with Foodbell. Use the shop phone instead.', code: 'foodbell_no_match' });
    }
    return match;
  }

  /** "I'm already on Foodbell": the store with this phone number or web address, with its details filled in. */
  async findStore(input: string): Promise<{ match: OnboardingFoodbell; details: CreateBusinessDto; listing: BusinessDocument | null }> {
    if (!(await this.foodbell.verificationEnabled())) throw new ServiceUnavailableException('Signing up through Foodbell isn’t available right now. Search for your takeaway instead.');
    const phone = normaliseUkPhone(input);
    const domain = phone ? null : normaliseWebsiteHost(input);
    if (!phone && !domain) throw new BadRequestException('Enter the phone number or web address of your Foodbell site, e.g. yourshop.foodbell.co.uk');
    let stores: FoodbellStore[];
    try {
      stores = await this.foodbell.lookup(phone ? { phone } : { domain: domain! });
    } catch (err) {
      if (err instanceof HttpException) throw new ServiceUnavailableException('We couldn’t check with Foodbell just now. Try again in a minute, or search for your takeaway instead.');
      throw err;
    }
    const usable = stores.flatMap((store) => {
      const match = this.toMatch(store);
      const postcode = canonicalUkPostcode(store.postcode);
      return match && postcode ? [{ store, match, postcode }] : [];
    });
    if (!usable.length) throw new NotFoundException({ message: 'We couldn’t find a verified Foodbell store with that. Check it, or search for your takeaway instead.', code: 'foodbell_no_match' });
    if (usable.length > 1) throw new BadRequestException({ message: 'Several Foodbell stores use that number. Enter the web address of the one you want to add.', code: 'foodbell_several' });

    const [{ store, match, postcode }] = usable;
    const orderUrl = normaliseUrl(store.orderUrl) ?? undefined;
    const details: CreateBusinessDto = {
      name: store.name.trim().slice(0, 120),
      postcode,
      address: text(store.address, 200),
      town: text(store.town, 80),
      // Never the owner's own number: this one is shown to customers
      phone: normaliseUkPhone(store.phone) ? store.phone! : undefined,
      email: store.email?.includes('@') ? store.email : undefined,
      description: text(store.description, 1500),
      orderUrl,
      website: orderUrl,
      delivery: store.delivery,
      collection: store.collection,
    };
    return { match, details, listing: await this.listingOf(match) };
  }

  /** The listing this store already has on TruOffers: connected to it, or plainly the same shop. */
  private async listingOf(store: OnboardingFoodbell): Promise<BusinessDocument | null> {
    const status = { $in: [BusinessStatus.ACTIVE, BusinessStatus.PENDING] };
    const connected = await this.claims.businesses.findOne({ 'foodbell.storeId': store.storeId, 'foodbell.status': 'connected', status });
    if (connected) return connected;
    const here = await this.claims.businesses.find({ postcodeCanonical: canonicalUkPostcode(store.postcode), status }).limit(50);
    const same = here.filter((b) => sameTakeaway(store, b));
    const phone = normaliseUkPhone(store.phone);
    return same.find((b) => phone && normaliseUkPhone(b.phone) === phone) ?? same[0] ?? null;
  }

  // ---------------------------------------------------------------------------------------------------
  // A claim that is already open (dashboard)
  // ---------------------------------------------------------------------------------------------------

  private async claimAndBusiness(claimId: string, user: AuthUser) {
    const claim = await this.claims.loadOwn(claimId, user);
    const business = await this.claims.businesses.findById(claim.businessId);
    if (!business) throw new NotFoundException('Business not found');
    const contested = business.frozen || business.members.some((m) => m.role === BusinessMemberRole.OWNER && String(m.userId) !== user.userId);
    // A co-owner renewing the yearly check is not a contest
    const open = EDITABLE.includes(claim.status) && !claim.foodbellCheck?.passedAt && (!contested || claim.kind === ClaimKind.REVERIFICATION);
    return { claim, business, open };
  }

  /** Whether the claimant can finish with a code to their number on Foodbell. */
  async options(claimId: string, user: AuthUser) {
    const { business, open } = await this.claimAndBusiness(claimId, user);
    const match = open ? await this.match(business) : null;
    return match
      ? { available: true, storeName: match.name, phoneHint: `•••• ${match.verificationPhone.slice(-4)}`, canText: canReceiveTexts(match.verificationPhone) }
      : { available: false };
  }

  async sendCode(claimId: string, channel: OtpChannel, user: AuthUser) {
    const { claim, business, open } = await this.claimAndBusiness(claimId, user);
    if (!open) throw new BadRequestException('This claim can’t be verified through Foodbell');
    return this.claims.sendFoodbellCode(claim, await this.confirm(business), channel);
  }

  async verifyCode(claimId: string, code: string, user: AuthUser) {
    const claim = await this.claims.loadOwn(claimId, user);
    await this.claims.verifyFoodbellCode(claim, code, user);
    await this.finish(claim, user);
    return this.claims.get(claimId, user);
  }

  // ---------------------------------------------------------------------------------------------------
  // The code was right
  // ---------------------------------------------------------------------------------------------------

  /**
   * Approves the claim and connects the store, so its menu and deals follow. True when the takeaway is verified.
   * Never throws: the person has done their part. A claim that can't be approved waits for a moderator, and a store
   * that can't be connected is tried again (FoodbellService.connectMissed).
   */
  async finish(claim: ClaimDocument, user: AuthUser): Promise<boolean> {
    const store = claim.foodbell;
    if (!store || !claim.foodbellCheck?.passedAt) return false;
    try {
      const { approved, hold } = await this.claimsAdmin.approveForFoodbell(claim, store, { queue: true });
      if (!approved) {
        this.logger.log(`Claim ${String(claim._id)} passed the Foodbell check but waits for a moderator: ${hold}`);
        return false;
      }
    } catch (err) {
      this.logger.error(`Approving claim ${String(claim._id)} through Foodbell failed: ${(err as Error).message}`);
      return false;
    }
    await this.foodbell.connectVerified(claim.businessId, store, user.userId).catch((err: Error) => this.logger.warn(`Connecting Foodbell store ${store.storeId} failed: ${err.message}`));
    return true;
  }
}
