import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  BusinessStatus,
  DiscountType,
  isVerifiedLevel,
  OfferStatus,
  PLAN_COUNTED_OFFER_STATUSES,
  PUBLIC_OFFER_STATUSES,
} from '../common/enums';
import { recountActiveOffers } from '../common/offer-counts';
import { FREE_ITEM_UNNAMED, isUnnamedFreebie } from '../common/offer-item';
import { checkLink } from '../common/order-link';
import { offerSlug } from '../common/public-offer';
import { OfferOrigin } from '../common/scraper.enums';
import { siteUrl } from '../platform/email.service';
import { EmailService } from '../platform/email.service';
import { SettingsService } from '../platform/settings.service';
import { PushService } from '../platform/push.service';
import { AnnouncedOffer, NearbyAlertsService } from '../platform/nearby-alerts.service';
import { SmsService } from '../platform/sms.service';
import { textOptOut } from '../platform/text-opt-out';
import { PlanLean, PlansService } from '../plans/plans.service';
import { AuditService } from '../scraper/audit/audit.service';
import { Business, BusinessDocument } from '../schemas/business.schema';
import { Offer, OfferDocument } from '../schemas/offer.schema';
import { ModerationRules } from '../schemas/site-settings.schema';
import { User, UserDocument, UserStatus } from '../schemas/user.schema';

type ModeratedFields = Pick<Offer, 'title' | 'description' | 'terms' | 'displayLabel' | 'discountType' | 'value' | 'redemptionUrl' | 'item'>;

/** The moderator's queue: offers waiting to be published, and live ones found not to say what is free. */
export const OFFERS_TO_REVIEW = {
  $or: [{ status: OfferStatus.PENDING }, { status: { $in: [...PUBLIC_OFFER_STATUSES, OfferStatus.SCHEDULED] }, moderationFlags: FREE_ITEM_UNNAMED }],
};

export const MODERATION_FLAG_LABELS: Record<string, string> = {
  banned_word: 'Contains a banned word',
  discount_too_high: 'Discount above the limit',
  link_domain_mismatch: "Link is not the business's website or a known ordering provider",
  previously_rejected: 'Rejected before, and changed in Foodbell since',
  [FREE_ITEM_UNNAMED]: 'Doesn’t say what is free',
};

/**
 * Spec "Moderation rules": banned words, a maximum discount, and the offer link's domain; and something free that
 * the offer doesn't name. An offer that trips one goes to the moderator queue instead of publishing itself.
 */
export function moderationFlags(
  offer: ModeratedFields,
  business: { website?: string | null; orderUrl?: string | null },
  rules: ModerationRules,
  knownProviders: readonly string[],
): string[] {
  const flags: string[] = [];
  const text = [offer.title, offer.description, offer.terms, offer.displayLabel].filter(Boolean).join(' ').toLowerCase();
  const hit = (rules.bannedWords ?? []).find((word) => {
    const w = word.trim().toLowerCase();
    return w && new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'u').test(text);
  });
  if (hit) flags.push(`banned_word:${hit}`);
  if (offer.discountType === DiscountType.PERCENT && (offer.value ?? 0) > (rules.maxDiscountPercent ?? 70)) flags.push('discount_too_high');
  if (rules.checkLinkDomain !== false && offer.redemptionUrl) {
    const result = checkLink(offer.redemptionUrl, business, knownProviders, { againstOrderUrl: true });
    if (result === 'mismatch' || result === 'invalid') flags.push('link_domain_mismatch');
  }
  if (isUnnamedFreebie(offer)) flags.push(FREE_ITEM_UNNAMED);
  return flags;
}

export interface PublishDecision {
  status: OfferStatus;
  flags: string[];
  // Why it didn't publish straight away, for the owner
  reason?: 'not_verified' | 'business_not_active' | 'plan_review' | 'moderation_rules';
}

/** Where a submitted offer goes, per the spec's offer lifecycle. */
@Injectable()
export class OfferPublishingService {
  private readonly logger = new Logger(OfferPublishingService.name);

  constructor(
    @InjectModel(Offer.name) private readonly offers: Model<OfferDocument>,
    @InjectModel(Business.name) private readonly businesses: Model<BusinessDocument>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    private readonly plans: PlansService,
    private readonly settings: SettingsService,
    private readonly email: EmailService,
    private readonly audit: AuditService,
    private readonly sms: SmsService,
    private readonly push: PushService,
    private readonly nearby: NearbyAlertsService,
  ) {}

  /**
   * - Not verified yet (level 0/1) or a hidden listing: saved as a draft, submitted automatically on verification.
   * - Verified on a plan with auto-approve and no moderation flag: live, or scheduled when it starts later.
   * - A deal mirrored from the business's connected Foodbell site: the same on any plan, as it is already running
   *   there. One a moderator rejected goes back to a moderator.
   * - Otherwise (Free plan, or a flag): the moderator queue.
   *
   * `reviewed`: our team wrote it and the owner approved it (src/addons), so the plan's review is done. A flag still counts.
   */
  async decide(
    business: BusinessDocument | Business,
    offer: ModeratedFields & Pick<Offer, 'startsAt'> & Partial<Pick<Offer, 'external' | 'status' | 'moderationFlags'>>,
    plan?: PlanLean,
    options: { reviewed?: boolean } = {},
  ): Promise<PublishDecision> {
    if (!isVerifiedLevel(business.verificationLevel)) return { status: OfferStatus.DRAFT, flags: [], reason: 'not_verified' };
    if (business.status !== BusinessStatus.ACTIVE) return { status: OfferStatus.DRAFT, flags: [], reason: 'business_not_active' };
    const settings = await this.settings.get();
    const flags = moderationFlags(offer, business, settings.moderation, settings.knownOrderingDomains);
    const effectivePlan = plan ?? (await this.plans.planFor((business as BusinessDocument)._id));
    if (!effectivePlan.autoApprove && !options.reviewed) {
      const mirrored = offer.external?.provider === 'foodbell' && business.foodbell?.status === 'connected';
      if (!mirrored) return { status: OfferStatus.PENDING, flags, reason: 'plan_review' };
      const rejected = offer.status === OfferStatus.REJECTED || (offer.status === OfferStatus.PENDING && offer.moderationFlags?.includes('previously_rejected'));
      if (rejected) flags.push('previously_rejected');
    }
    if (flags.length) return { status: OfferStatus.PENDING, flags, reason: 'moderation_rules' };
    return { status: this.liveStatus(offer), flags };
  }

  liveStatus(offer: Pick<Offer, 'startsAt'>): OfferStatus {
    return offer.startsAt && offer.startsAt.getTime() > Date.now() ? OfferStatus.SCHEDULED : OfferStatus.ACTIVE;
  }

  /**
   * Spec T3.5: live offers capped per plan. How many more a business can have, or null when there is no limit.
   * Imported offers from the business's own website don't count.
   */
  async room(businessId: Types.ObjectId, plan: PlanLean, excludeOfferId?: Types.ObjectId): Promise<number | null> {
    const max = plan.limits?.maxLiveOffers ?? 2;
    if (max < 0) return null;
    const count = await this.offers.countDocuments({
      businessId,
      status: { $in: PLAN_COUNTED_OFFER_STATUSES },
      origin: { $ne: OfferOrigin.SCRAPER },
      ...(excludeOfferId ? { _id: { $ne: excludeOfferId } } : {}),
    });
    return Math.max(0, max - count);
  }

  async assertWithinLimit(business: BusinessDocument, plan: PlanLean, excludeOfferId?: Types.ObjectId) {
    const max = plan.limits?.maxLiveOffers ?? 2;
    if ((await this.room(business._id, plan, excludeOfferId)) === 0) {
      throw new ForbiddenException({
        message: `Your ${plan.name} plan allows ${max} live offer${max === 1 ? '' : 's'}. Pause one, or upgrade to post more.`,
        code: 'plan_limit',
        limit: max,
      });
    }
  }

  /** After a status change: denormalised counts, the first-publish date and follower alerts. */
  async afterStatusChange(offer: OfferDocument, previous: OfferStatus | undefined) {
    if (offer.status === OfferStatus.ACTIVE && previous !== OfferStatus.ACTIVE) {
      if (!offer.publishedAt) {
        await this.offers.updateOne({ _id: offer._id }, { $set: { publishedAt: new Date() } });
        await this.alertFollowers(offer);
      }
    }
    await recountActiveOffers(this.offers, this.businesses, offer.businessId);
  }

  /**
   * Followers hear when a takeaway they follow posts an offer: by email (offerAlerts, on unless turned off), by
   * text to a confirmed mobile when they chose it (offerAlertsSms), and by push on every device where they allowed
   * notifications. Sent once per offer, the first time it goes live. Then app users nearby hear about it
   * (NearbyAlertsService), except on phones that already got it as followers.
   */
  async alertFollowers(offer: AnnouncedOffer) {
    const appPhonesSent = new Set<string>();
    try {
      const business = await this.businesses.findById(offer.businessId).select('name slug status').lean();
      // Off the site: the link would lead nowhere
      if (business?.status !== BusinessStatus.ACTIVE) return;
      const followers = await this.users
        .find({ followedBusinesses: String(offer.businessId), status: UserStatus.ACTIVE })
        .select('email offerAlerts offerAlertsSms offerAlertPhone')
        .limit(2000)
        .lean();
      const path = `/offer/${offer._id}-${offerSlug(offer.title, business.name)}`;
      const link = siteUrl(path);
      const withDevices = await this.push.usersWithDevices(followers.map((f) => f._id));
      for (const follower of followers) {
        if (follower.offerAlerts !== false) {
          await this.email.send({ to: follower.email, template: 'follower_offer_alert', vars: { businessName: business.name, offerTitle: offer.title, link } });
        }
        if (follower.offerAlertsSms && follower.offerAlertPhone) {
          const text = `TruOffers: ${business.name} posted a new offer: ${offer.title}. ${link}${textOptOut(String(follower._id), 'alerts')}`;
          await this.sms.send(follower.offerAlertPhone, text, 'follower_offer_alert');
        }
        if (withDevices.has(String(follower._id))) {
          await this.push.sendToUser(
            follower._id,
            {
              title: `New offer from ${business.name}`,
              body: offer.title,
              url: path,
              tag: `offer-${String(offer._id)}`,
              appData: { type: 'offer', offerId: String(offer._id), businessSlug: business.slug },
            },
            appPhonesSent,
          );
        }
      }
    } catch (err) {
      this.logger.warn(`Follower alerts for ${String(offer._id)} failed: ${(err as Error).message}`);
    }
    // In the background: the person publishing doesn't wait for every phone nearby. It never throws.
    void this.nearby.announce(offer, { skipInstallationIds: appPhonesSent });
  }

  /**
   * Spec: "Offers from a Level 1 business are saved as drafts and go live only after verification." When the
   * claim is approved, the drafts the owner submitted go through the normal decision.
   */
  async submitHeldDrafts(businessId: Types.ObjectId) {
    const business = await this.businesses.findById(businessId);
    if (!business) return { submitted: 0 };
    const drafts = await this.offers.find({ businessId, status: OfferStatus.DRAFT, submitWhenVerified: true });
    const plan = await this.plans.planFor(businessId);
    let submitted = 0;
    for (const offer of drafts) {
      try {
        await this.assertWithinLimit(business, plan, offer._id);
      } catch {
        // Over the plan's limit: it stays a draft; the owner sees the upgrade prompt when they submit it.
        continue;
      }
      const decision = await this.decide(business, offer, plan);
      const previous = offer.status;
      offer.set({ status: decision.status, moderationFlags: decision.flags.length ? decision.flags : undefined, submitWhenVerified: false });
      await offer.save();
      await this.afterStatusChange(offer, previous);
      await this.audit.record({ action: 'offer.submitted_on_verification', targetType: 'Offer', targetId: offer._id, before: { status: previous }, after: { status: decision.status, flags: decision.flags } });
      submitted++;
    }
    return { submitted };
  }

  isPublic(status: OfferStatus) {
    return PUBLIC_OFFER_STATUSES.includes(status);
  }
}
