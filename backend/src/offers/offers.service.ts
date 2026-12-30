import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Offer, OfferDocument } from '../schemas/offer.schema';
import { Business, BusinessDocument } from '../schemas/business.schema';
import { Category, CategoryDocument } from '../schemas/category.schema';
import { Promotion, PromotionDocument } from '../schemas/promotion.schema';
import { Redemption, RedemptionDocument } from '../schemas/redemption.schema';
import { BusinessStatus, DiscountType, OfferStatus, PromotionPlacement, PUBLIC_OFFER_STATUSES, RedemptionType, SLOT_HOLDING_PROMOTION_STATUSES } from '../common/enums';
import { AuthUser } from '../common/decorators';
import { ActorContext } from '../common/actor-context';
import { BusinessAccessService } from '../common/business-access';
import { recountActiveOffers } from '../common/offer-counts';
import { addressCity } from '../common/cities';
import { isCountingDown, lastUsable, stillOn } from '../common/offer-end';
import { offerItemOf, ORIGINAL_TEXT_MAX, saysUpTo, unitSaid } from '../common/offer-item';
import { offerSlug, PUBLIC_OFFER_PROJECTION, withImportNotice, withPublicTitle } from '../common/public-offer';
import { normaliseUrl } from '../common/order-link';
import { milesBetween } from '../common/postcode.util';
import { OfferOrigin } from '../common/scraper.enums';
import { isIsoDate, londonEndOfDay, londonStartOfDay } from '../scraper/extraction/london-time';
import { fingerprintOfPublishedOffer } from '../scraper/lifecycle/offer-mapping';
import { removeAsMerchant, takeOverAsMerchant } from '../scraper/lifecycle/merchant-management';
import { AuditService } from '../scraper/audit/audit.service';
import { PlanLean, PlansService } from '../plans/plans.service';
import { BoostsService, leadingOffers } from '../promotions/boosts.service';
import { CreateOfferDto, DISPLAY_LABEL_MAX, RedeemOfferDto, UpdateOfferDto } from './offers.dto';
import { OfferPublishingService } from './offer-publishing.service';

// An identical offer (same business and content fingerprint) can only be live once.
export function isDuplicateOffer(err: unknown): boolean {
  return (err as { code?: number; keyPattern?: Record<string, unknown> }).code === 11000 &&
    'dedupeKey' in ((err as { keyPattern?: Record<string, unknown> }).keyPattern ?? {});
}

export const DUPLICATE_OFFER_MESSAGE = 'An identical offer is already live for this business';

// A bare calendar day means the whole day in the UK: starts at 00:00 and ends at 23:59:59 London time.
export function offerStart(value?: string): Date | undefined {
  if (!value) return undefined;
  return isIsoDate(value) ? londonStartOfDay(value) : new Date(value);
}
export function offerEnd(value?: string | null): Date | undefined {
  if (!value) return undefined;
  return isIsoDate(value) ? londonEndOfDay(value) : new Date(value);
}

export function defaultLabel(dto: Pick<CreateOfferDto, 'discountType' | 'value'>): string {
  switch (dto.discountType) {
    case DiscountType.PERCENT:
      return `${dto.value ?? 0}% off`;
    case DiscountType.FIXED:
      return `£${dto.value ?? 0} off`;
    case DiscountType.BOGOF:
      return 'Buy 1 Get 1 Free';
    case DiscountType.FREE_ITEM:
      return 'Freebie';
    case DiscountType.MEAL_DEAL:
      return dto.value ? `Deal £${dto.value}` : 'Meal deal';
    case DiscountType.FREE_DELIVERY:
      return 'Free delivery';
    default:
      return 'Special offer';
  }
}

// Offers mirrored from the business's Foodbell site (src/foodbell) change there: an edit here would be overwritten,
// and a deleted one would come back, at the next sync. Pausing here is kept.
function assertNotMirrored(offer: Pick<Offer, 'external'>) {
  if (offer.external?.provider === 'foodbell') {
    throw new BadRequestException({ message: 'This deal comes from your Foodbell site. Change or switch it off in Foodbell and TruOffers updates within a minute. You can pause it here.', code: 'mirrored_offer' });
  }
}

// The business fields public offer cards show: who, where, the logo and a photo, and whether it's open now.
export const OFFER_CARD_BUSINESS_FIELDS =
  'name slug town postcode postcodeArea verificationLevel isFoodbellClient reviews logoUrl coverUrl photos openingHours holidayHours orderUrl phone website status categories';

// Owners edit content; statuses move only through the actions below.
const CONTENT_FIELDS = [
  'title', 'description', 'discountType', 'value', 'displayLabel', 'minOrder', 'redemptionType', 'code', 'redemptionUrl',
  'terms', 'imageUrl', 'collection', 'delivery', 'newCustomersOnly', 'eligibleWeekdays', 'dailyStartTime', 'dailyEndTime',
  'maxRedemptions', 'promotionalPrice', 'item', 'maxDiscount',
] as const;
// Worked out from the ones above
const DERIVED_FIELDS = ['originalText', 'valueUnit', 'upTo', 'orderTypes'] as const;

/**
 * What the offer's title and description are built from, beside the fields its owner fills in. `current` is the
 * offer being edited: what it stated before stands unless the edit says otherwise.
 */
export function titleFieldsFrom(dto: Partial<CreateOfferDto>, current?: Offer): Partial<Offer> {
  const offer = { ...current, ...Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)) } as CreateOfferDto & Offer;
  const { discountType, title } = offer;
  const eitherUnit = [DiscountType.COLLECTION_DISCOUNT, DiscountType.DELIVERY_DISCOUNT].includes(discountType);
  const fields: Partial<Offer> = {
    valueUnit:
      discountType === DiscountType.PERCENT
        ? 'percent'
        : discountType === DiscountType.FIXED
          ? 'pounds'
          : eitherUnit
            ? (unitSaid(title, offer.value) ?? (discountType === current?.discountType ? current?.valueUnit : undefined))
            : undefined,
    upTo: saysUpTo(title) && [DiscountType.PERCENT, DiscountType.FIXED].includes(discountType) ? true : undefined,
  };
  // Only a percentage can have a cap
  if (discountType !== DiscountType.PERCENT && (dto.maxDiscount !== undefined || current?.discountType === DiscountType.PERCENT)) fields.maxDiscount = undefined;
  // The form asks for the item. Anything else that posts offers (a Foodbell deal) has it in the title.
  if (dto.item !== undefined) fields.item = dto.item?.trim() || undefined;
  else if (!current?.item || title !== current.title || discountType !== current.discountType) {
    fields.item = offerItemOf({ discountType, title, freeItem: current?.freeItem, applicableProducts: current?.applicableProducts, promotionalPrice: offer.promotionalPrice });
  }
  if (dto.collection !== undefined || dto.delivery !== undefined) {
    fields.orderTypes = [...(offer.collection !== false ? (['collection'] as const) : []), ...(offer.delivery !== false ? (['delivery'] as const) : [])];
  }
  // The owner's own words, as typed. Editing an offer from the owner's website replaces the website's words.
  if (dto.title !== undefined || dto.description !== undefined) {
    const changed = !current || (dto.title !== undefined && dto.title !== current.title) || (dto.description !== undefined && (dto.description || '') !== (current.description ?? ''));
    if (changed || !current?.originalText) fields.originalText = [title, offer.description].filter((part) => part?.trim()).join('\n').slice(0, ORIGINAL_TEXT_MAX);
  }
  return fields;
}

// What the title of an offer that is over is written from (frontend/lib/offer-wording.ts)
const ENDED_TITLE_FIELDS = ['discountType', 'value', 'valueUnit', 'upTo', 'item', 'minOrder', 'requiredSpend', 'promotionalPrice'] as const;

const TAB_STATUSES: Record<string, OfferStatus[]> = {
  live: [OfferStatus.ACTIVE, OfferStatus.REVISION_PENDING],
  scheduled: [OfferStatus.SCHEDULED],
  pending: [OfferStatus.PENDING],
  paused: [OfferStatus.PAUSED],
  expired: [OfferStatus.EXPIRED],
  rejected: [OfferStatus.REJECTED],
  draft: [OfferStatus.DRAFT],
  hidden: [OfferStatus.HIDDEN_BY_REPORTS, OfferStatus.REMOVED, OfferStatus.POSSIBLY_REMOVED, OfferStatus.EXPIRY_REVIEW],
};

@Injectable()
export class OffersService {
  constructor(
    @InjectModel(Offer.name) private offerModel: Model<OfferDocument>,
    @InjectModel(Business.name) private businessModel: Model<BusinessDocument>,
    @InjectModel(Redemption.name) private redemptionModel: Model<RedemptionDocument>,
    @InjectModel(Promotion.name) private promotionModel: Model<PromotionDocument>,
    @InjectModel(Category.name) private categoryModel: Model<CategoryDocument>,
    private readonly boosts: BoostsService,
    private readonly access: BusinessAccessService,
    private readonly plans: PlansService,
    private readonly publishing: OfferPublishingService,
    private readonly audit: AuditService,
  ) {}

  // -------------------------------------------------------------------------------------------------
  // Public
  // -------------------------------------------------------------------------------------------------

  /**
   * Live offers from everywhere, or one takeaway's (none if it isn't public). From everywhere, the ones an admin
   * boosted come first.
   */
  async listPublic(params: { businessId?: string; category?: string; limit?: number }) {
    const now = new Date();
    if (params.businessId && !Types.ObjectId.isValid(params.businessId)) return [];
    const category = params.category ? await this.categoryModel.findOne({ slug: params.category }).select('_id').lean() : null;
    if (params.category && !category) return [];
    const activeBusinesses = await this.businessModel.distinct('_id', {
      status: BusinessStatus.ACTIVE,
      ...(params.businessId ? { _id: new Types.ObjectId(params.businessId) } : {}),
      ...(category ? { categories: category._id } : {}),
    });
    const filter: Record<string, unknown> = {
      status: { $in: PUBLIC_OFFER_STATUSES },
      businessId: { $in: activeBusinesses },
      $or: [{ endsAt: null }, { endsAt: { $gte: now } }],
    };
    const limit = Math.min(100, params.limit || 24);
    const find = (extra: Record<string, unknown> = {}) =>
      this.offerModel
        .find({ $and: [filter, extra] })
        .select(PUBLIC_OFFER_PROJECTION)
        .sort({ featured: -1, createdAt: -1 })
        .limit(limit)
        .populate({ path: 'businessId', select: OFFER_CARD_BUSINESS_FIELDS, populate: { path: 'categories', select: 'name slug emoji' } })
        .lean();
    const boosted = params.businessId ? [] : leadingOffers(await this.boosts.live(now), { categoryId: category ? String(category._id) : undefined });
    if (!boosted.length) return (await find()).map((o) => this.publicShape(o));
    const lead = (await find({ _id: { $in: boosted } })).filter((o) => stillOn(o, now)).sort((a, b) => boosted.indexOf(String(a._id)) - boosted.indexOf(String(b._id)));
    const rest = await find({ _id: { $nin: lead.map((o) => o._id) } });
    return [...lead.map((o) => ({ ...this.publicShape(o), promoted: true })), ...rest.map((o) => this.publicShape(o))].slice(0, limit);
  }

  publicShape<T extends { _id: Types.ObjectId; title: string; businessId?: unknown }>(offer: T) {
    const business = offer.businessId as { name?: string } | undefined;
    return withPublicTitle(offer, business?.name);
  }

  /**
   * "More offers nearby" under an offer: live offers from other takeaways within about 10 miles, nearest first, then
   * (if there aren't enough) from takeaways of the same cuisine anywhere. Each carries its distance from this one.
   */
  async nearby(idOrSlug: string, limit = 4) {
    const id = idOrSlug.slice(0, 24);
    if (!Types.ObjectId.isValid(id)) return [];
    const offer = await this.offerModel.findById(id).select('businessId').lean();
    const home = offer ? await this.businessModel.findById(offer.businessId).select('location categories').lean() : null;
    if (!home) return [];
    const now = new Date();
    const live = { status: { $in: PUBLIC_OFFER_STATUSES }, $or: [{ endsAt: null }, { endsAt: { $gte: now } }] };
    const point = home.location?.coordinates?.length === 2 ? home.location.coordinates : null;

    // Takeaways around it, nearest first
    const around: Types.ObjectId[] = point
      ? (
          await this.businessModel
            .find({ _id: { $ne: home._id }, status: BusinessStatus.ACTIVE, location: { $nearSphere: { $geometry: { type: 'Point', coordinates: point }, $maxDistance: 16_000 } } })
            .select('_id')
            .limit(40)
            .lean()
        ).map((b) => b._id)
      : [];
    // Then the same cuisine anywhere
    const sameCuisine = home.categories?.length
      ? (await this.businessModel.find({ _id: { $nin: [home._id, ...around] }, status: BusinessStatus.ACTIVE, categories: { $in: home.categories } }).select('_id').limit(40).lean()).map((b) => b._id)
      : [];
    const order = [...around, ...sameCuisine].map(String);
    if (!order.length) return [];

    const offers = await this.offerModel
      .find({ ...live, businessId: { $in: [...around, ...sameCuisine] } })
      .select(PUBLIC_OFFER_PROJECTION)
      .populate({ path: 'businessId', select: `${OFFER_CARD_BUSINESS_FIELDS} location`, populate: { path: 'categories', select: 'name slug emoji' } })
      .lean();
    // One offer per takeaway (its newest that can still be used), in the order above
    const byBusiness = new Map<string, (typeof offers)[number]>();
    for (const o of offers.filter((found) => stillOn(found, now)).sort((a, b) => +((b as { createdAt?: Date }).createdAt ?? 0) - +((a as { createdAt?: Date }).createdAt ?? 0))) {
      const key = String((o.businessId as unknown as { _id: Types.ObjectId })._id);
      if (!byBusiness.has(key)) byBusiness.set(key, o);
    }
    return order
      .filter((key) => byBusiness.has(key))
      .slice(0, Math.min(8, limit))
      .map((key) => {
        const o = byBusiness.get(key)!;
        const b = o.businessId as unknown as { location?: { coordinates?: number[] } } & Record<string, unknown>;
        const there = b.location?.coordinates;
        const { location: _location, ...business } = b;
        return {
          ...this.publicShape(o),
          businessId: business,
          business: { ...business, distanceMiles: point && there?.length === 2 ? milesBetween(point, there) : null },
        };
      });
  }

  /**
   * Accepts "{id}" or the shareable "{id}-{slug}". Unpublished offers and hidden listings don't load. Nor do expired
   * offers, unless asked for with `ended`: the Android app shows a 404 as "This offer has ended", and would take
   * anything else for an offer that is still on.
   */
  async getPublic(idOrSlug: string, options: { ended?: boolean } = {}) {
    const id = idOrSlug.slice(0, 24);
    const offer = Types.ObjectId.isValid(id)
      ? await this.offerModel
          .findOne({ _id: id, status: { $in: PUBLIC_OFFER_STATUSES } })
          .select(PUBLIC_OFFER_PROJECTION)
          .populate({ path: 'businessId', select: `${OFFER_CARD_BUSINESS_FIELDS} address`, populate: { path: 'categories', select: 'name slug emoji' } })
          .lean()
      : null;
    const business = offer?.businessId as unknown as (Business & { city?: string }) | null | undefined;
    if (offer && business?.status === BusinessStatus.ACTIVE && (!options.ended || stillOn(offer))) {
      business.city = addressCity(business);
      return this.publicShape(offer);
    }
    return (options.ended && (await this.endedOffer(id))) || this.checkingAvailability(id);
  }

  /** Where a published offer's page is now: its address has its title in it, which can change. */
  async slugOf(id: string): Promise<{ slug: string }> {
    const offer = Types.ObjectId.isValid(id)
      ? await this.offerModel.findOne({ _id: id, status: { $in: PUBLIC_OFFER_STATUSES } }).select('title businessId').populate('businessId', 'name status').lean()
      : null;
    const business = offer?.businessId as unknown as { name: string; status?: BusinessStatus } | null | undefined;
    if (!offer || business?.status !== BusinessStatus.ACTIVE) throw new NotFoundException('Offer not found');
    return { slug: offerSlug(offer.title, business.name) };
  }

  /** An offer that is over: which one it was, and what its takeaway has on now. Null when there is none to show. */
  private async endedOffer(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    const offer = await this.offerModel
      .findOne({
        _id: id,
        $or: [
          // Over, but not marked yet: the job runs every 5 minutes, and only looks at the end date
          { status: { $in: PUBLIC_OFFER_STATUSES } },
          { status: OfferStatus.EXPIRED, external: null },
          // A Foodbell deal expires when it is taken down there, even one a moderator was still to pass, or had
          // rejected or hidden: its words must not appear here now
          { status: OfferStatus.EXPIRED, publishedAt: { $ne: null }, moderationFlags: null, rejectReasonCode: null, hiddenByReportsAt: null },
        ],
      })
      .select(`${ENDED_TITLE_FIELDS.join(' ')} title businessId endsAt eligibleWeekdays dailyStartTime dailyEndTime`)
      .populate('businessId', 'name slug town status')
      .lean();
    const business = offer?.businessId as unknown as { _id: Types.ObjectId; name: string; status?: BusinessStatus } | null | undefined;
    if (!offer || business?.status !== BusinessStatus.ACTIVE) return null;
    const now = new Date();
    const last = lastUsable(offer);
    const current = await this.listPublic({ businessId: String(business._id) });
    return {
      _id: offer._id,
      ...withPublicTitle({ title: offer.title, ...Object.fromEntries(ENDED_TITLE_FIELDS.map((field) => [field, offer[field]])) }, business.name),
      availability: 'ended' as const,
      // Left out when it stopped before its end date, or had none: all claimed, or taken off
      endedAt: last && last <= now ? last : undefined,
      business,
      offers: current.filter((o) => stillOn(o, now)),
    };
  }

  /**
   * Spec §9: an imported offer a recheck could not find is hidden at once, and its link says it is being
   * checked rather than 404ing. Nothing of the offer itself is shown while that is going on.
   */
  private async checkingAvailability(id: string): Promise<{ _id: Types.ObjectId; availability: 'checking'; business: unknown }> {
    const offer = Types.ObjectId.isValid(id)
      ? await this.offerModel
          .findOne({ _id: id, status: OfferStatus.POSSIBLY_REMOVED, origin: OfferOrigin.SCRAPER })
          .select('_id businessId')
          .populate('businessId', 'name slug town status')
          .lean()
      : null;
    const business = offer?.businessId as unknown as { status?: BusinessStatus } | undefined;
    if (!offer || business?.status !== BusinessStatus.ACTIVE) throw new NotFoundException('Offer not found');
    return { _id: offer._id, availability: 'checking', business: offer.businessId };
  }

  // Redemption per blueprint section 9
  async redeem(offerId: string, dto: RedeemOfferDto, userId?: string) {
    const offer = Types.ObjectId.isValid(offerId) ? await this.offerModel.findById(offerId) : null;
    if (!offer || !PUBLIC_OFFER_STATUSES.includes(offer.status) || !(await this.businessModel.exists({ _id: offer.businessId, status: BusinessStatus.ACTIVE }))) {
      throw new NotFoundException('Offer not available');
    }
    if (offer.endsAt && offer.endsAt < new Date()) {
      throw new BadRequestException('Offer has expired');
    }
    if (offer.maxRedemptions > 0 && offer.redemptionCount >= offer.maxRedemptions) {
      throw new BadRequestException('Offer fully redeemed');
    }
    // Fraud control: one redemption per user/session per offer
    const dupFilter: Record<string, unknown> = { offerId: offer._id };
    if (userId) dupFilter.customerId = new Types.ObjectId(userId);
    else if (dto.sessionId) dupFilter.sessionId = dto.sessionId;
    if (userId || dto.sessionId) {
      const dup = await this.redemptionModel.findOne(dupFilter);
      if (dup) return this.redemptionResponse(offer, true);
    }

    await this.redemptionModel.create({
      offerId: offer._id,
      businessId: offer.businessId,
      customerId: userId ? new Types.ObjectId(userId) : undefined,
      sessionId: dto.sessionId,
      code: offer.code,
      channel: dto.channel || 'code_copy',
    });
    offer.redemptionCount += 1;
    if (offer.maxRedemptions > 0 && offer.redemptionCount >= offer.maxRedemptions) {
      offer.status = OfferStatus.EXPIRED; // usage cap reached
      offer.expiredAt = new Date();
    }
    await offer.save();
    if (offer.status === OfferStatus.EXPIRED) await recountActiveOffers(this.offerModel, this.businessModel, offer.businessId);
    return this.redemptionResponse(offer, false);
  }

  private redemptionResponse(offer: OfferDocument, alreadyRedeemed: boolean) {
    return {
      offerId: offer.id,
      redemptionType: offer.redemptionType,
      code: offer.code,
      redemptionUrl: offer.redemptionUrl,
      terms: offer.terms,
      alreadyRedeemed,
    };
  }

  // -------------------------------------------------------------------------------------------------
  // The business's offers (spec "My offers")
  // -------------------------------------------------------------------------------------------------

  async listForBusiness(businessId: string, user: AuthUser, tab?: string) {
    const business = await this.access.load(businessId, user, 'staff');
    const base = { businessId: business._id, status: { $ne: OfferStatus.REMOVED } } as Record<string, unknown>;
    const counts = await this.offerModel.aggregate([
      { $match: { businessId: business._id } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]);
    const byStatus = new Map(counts.map((c) => [c._id as string, c.count as number]));
    const tabCounts = Object.fromEntries(
      Object.entries(TAB_STATUSES).map(([name, statuses]) => [name, statuses.reduce((sum, s) => sum + (byStatus.get(s) ?? 0), 0)]),
    );
    const filter = tab && TAB_STATUSES[tab] ? { businessId: business._id, status: { $in: TAB_STATUSES[tab] } } : base;
    const offers = await this.offerModel
      .find(filter)
      .select('-evidence -dedupeKey -contentFingerprint -adapterId -adapterVersion -offerTypeRaw -sources')
      .sort({ updatedAt: -1 })
      .lean();
    return { offers: offers.map(withImportNotice), counts: tabCounts };
  }

  async getForBusiness(offerId: string, user: AuthUser) {
    const offer = Types.ObjectId.isValid(offerId)
      ? await this.offerModel.findById(offerId).select('-evidence -dedupeKey -contentFingerprint -adapterId -adapterVersion -offerTypeRaw').lean()
      : null;
    if (!offer) throw new NotFoundException('Offer not found');
    await this.access.load(String(offer.businessId), user, 'staff');
    return withImportNotice(offer);
  }

  /** Plan gates in the offer editor (spec plan table: scheduled offers and coupon codes are Standard and up). */
  private assertPlanFeatures(plan: PlanLean, dto: Partial<CreateOfferDto>, startsAt?: Date) {
    if (startsAt && startsAt.getTime() > Date.now() + 60_000 && !plan.flags?.scheduledOffers) {
      throw new ForbiddenException({ message: `Scheduling an offer for later is not on the ${plan.name} plan. Upgrade, or start it today.`, code: 'plan_feature', feature: 'scheduledOffers' });
    }
    if (dto.redemptionType === RedemptionType.CODE && !plan.flags?.couponCodes) {
      throw new ForbiddenException({ message: `Coupon codes are not on the ${plan.name} plan. Upgrade, or choose another way to redeem.`, code: 'plan_feature', feature: 'couponCodes' });
    }
  }

  private contentFrom(dto: Partial<CreateOfferDto>) {
    const fields: Record<string, unknown> = {};
    for (const field of CONTENT_FIELDS) {
      if (dto[field] !== undefined) fields[field] = dto[field];
    }
    if (dto.redemptionType && dto.redemptionType !== RedemptionType.CODE) fields.code = undefined;
    if (typeof fields.code === 'string') fields.code = (fields.code as string).trim().toUpperCase() || undefined;
    if (typeof fields.redemptionUrl === 'string') {
      const raw = (fields.redemptionUrl as string).trim();
      if (raw) {
        const url = normaliseUrl(raw);
        if (!url) throw new BadRequestException('The offer link is not a valid web address');
        fields.redemptionUrl = url;
      } else fields.redemptionUrl = undefined;
    }
    if (fields.imageUrl === '') fields.imageUrl = undefined;
    // null takes the price off, and the maximum discount
    if (fields.promotionalPrice === null) fields.promotionalPrice = undefined;
    if (fields.maxDiscount === null) fields.maxDiscount = undefined;
    // null takes the time window off
    if (fields.dailyStartTime === null) fields.dailyStartTime = undefined;
    if (fields.dailyEndTime === null) fields.dailyEndTime = undefined;
    if (fields.eligibleWeekdays && (fields.eligibleWeekdays as string[]).length === 0) fields.eligibleWeekdays = undefined;
    return fields;
  }

  private validateSchedule(startsAt?: Date, endsAt?: Date, dto?: Partial<CreateOfferDto>) {
    if (startsAt && endsAt && endsAt <= startsAt) throw new BadRequestException('The end date must be after the start date');
    if (endsAt && endsAt.getTime() < Date.now()) throw new BadRequestException('The end date is in the past');
    if (dto?.redemptionType === RedemptionType.CODE && !dto.code?.trim()) throw new BadRequestException('Enter the coupon code customers should use');
    if (dto?.redemptionType === RedemptionType.DIRECT_LINK && !dto.redemptionUrl?.trim()) {
      // The business's own order link is used when the offer has none.
    }
    if ((dto?.dailyStartTime && !dto.dailyEndTime) || (!dto?.dailyStartTime && dto?.dailyEndTime)) {
      throw new BadRequestException('Set both the start and end of the time window');
    }
    // "Available for" has to make sense: something, and what the deal type implies
    if (dto?.delivery === false && dto.collection === false) throw new BadRequestException('Choose whether the offer is for collection, delivery or both');
    if ((dto?.discountType === DiscountType.FREE_DELIVERY || dto?.discountType === DiscountType.DELIVERY_DISCOUNT) && dto.delivery === false) {
      throw new BadRequestException('A delivery offer has to be available for delivery');
    }
    if (dto?.discountType === DiscountType.COLLECTION_DISCOUNT && dto.collection === false) {
      throw new BadRequestException('A collection offer has to be available for collection');
    }
  }

  /**
   * A countdown customers have seen has to be true (UK law bans false "limited time" claims), so an owner can't move
   * the end later in the offer's last 24 hours, or once a flash deal is booked for it. Ending it sooner is fine.
   */
  private async assertEndStands(offer: OfferDocument, next: Pick<Offer, 'endsAt' | 'eligibleWeekdays' | 'dailyStartTime' | 'dailyEndTime'>) {
    const current = lastUsable(offer);
    if (!offer.publishedAt || !current || current <= new Date()) return;
    // The editor sends times to the minute
    const wanted = lastUsable(next);
    if (wanted && wanted.getTime() <= current.getTime() + 60_000) return;
    if (isCountingDown(offer)) {
      throw new BadRequestException({ message: 'Customers can see this offer counting down, so it can’t be made to end later. Let it finish, then post a new one.', code: 'countdown_running' });
    }
    if (await this.promotionModel.exists({ offerId: offer._id, productKey: PromotionPlacement.FLASH_DEAL, status: { $in: SLOT_HOLDING_PROMOTION_STATUSES }, endsAt: { $gt: new Date() } })) {
      throw new BadRequestException({ message: 'This offer is booked as a flash deal, so it can’t be made to end later.', code: 'flash_booked' });
    }
  }

  /** `external`: the offer mirrors a deal on the business's ordering platform (src/foodbell). */
  async create(businessId: string, dto: CreateOfferDto, user: AuthUser, options: { external?: Offer['external'] } = {}) {
    const business = await this.access.load(businessId, user, 'staff', { write: true });
    const plan = await this.plans.planFor(business._id);
    const startsAt = offerStart(dto.startsAt);
    const endsAt = offerEnd(dto.endsAt);
    this.validateSchedule(startsAt, endsAt, dto);
    this.assertPlanFeatures(plan, dto, startsAt);
    const content = { ...this.contentFrom(dto), ...titleFieldsFrom(dto) } as Record<string, unknown>;
    content.displayLabel = (dto.displayLabel?.trim() || defaultLabel(dto)).slice(0, DISPLAY_LABEL_MAX);

    let status = OfferStatus.DRAFT;
    let flags: string[] = [];
    let submitWhenVerified = false;
    if (dto.submit) {
      await this.publishing.assertWithinLimit(business, plan);
      const decision = await this.publishing.decide(business, { ...(content as unknown as Offer), startsAt, external: options.external }, plan);
      status = decision.status;
      flags = decision.flags;
      submitWhenVerified = decision.status === OfferStatus.DRAFT;
    }

    const offer = await this.offerModel
      .create({
        ...content,
        businessId: business._id,
        startsAt,
        endsAt,
        status,
        moderationFlags: flags.length ? flags : undefined,
        submitWhenVerified,
        external: options.external,
        // Fingerprinted like imported offers, so a later scrape of the same offer is never duplicated.
        contentFingerprint: fingerprintOfPublishedOffer({
          title: dto.title,
          discountType: dto.discountType,
          value: dto.value ?? 0,
          code: content.code as string | undefined,
          minOrder: dto.minOrder ?? 0,
          promotionalPrice: content.promotionalPrice as number | undefined,
          endsAt,
        }),
      })
      .catch((err) => {
        throw isDuplicateOffer(err) ? new ConflictException(DUPLICATE_OFFER_MESSAGE) : err;
      });
    await this.publishing.afterStatusChange(offer, undefined);
    await this.audit.record({ action: 'offer.created', targetType: 'Offer', targetId: offer._id, after: { title: offer.title, status, business: String(business._id), flags } });
    return { offer, decision: { status, flags, submitWhenVerified } };
  }

  private async loadManaged(offerId: string, user: AuthUser) {
    const offer = Types.ObjectId.isValid(offerId) ? await this.offerModel.findById(offerId) : null;
    if (!offer) throw new NotFoundException('Offer not found');
    const business = await this.access.load(String(offer.businessId), user, 'staff', { write: true });
    if (offer.status === OfferStatus.REMOVED) throw new BadRequestException('This offer was removed');
    return { offer, business };
  }

  /**
   * Edits. A live or scheduled offer is checked again: if it still passes it stays published, otherwise it waits
   * for a moderator. A rejected offer becomes a draft until it is resubmitted.
   */
  async update(offerId: string, dto: UpdateOfferDto, user: AuthUser, options: { fromSource?: boolean } = {}) {
    const { offer, business } = await this.loadManaged(offerId, user);
    if (offer.status === OfferStatus.EXPIRED) throw new BadRequestException('This offer has ended. Re-post it as a new draft instead.');
    if (!options.fromSource) assertNotMirrored(offer);
    const plan = await this.plans.planFor(business._id);
    const startsAt = dto.startsAt !== undefined ? offerStart(dto.startsAt) : offer.startsAt;
    const endsAt = dto.endsAt !== undefined ? offerEnd(dto.endsAt) : offer.endsAt;
    // Validation DTOs carry every declared field, absent ones as undefined: only what was sent overrides.
    const sent = Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)) as Partial<CreateOfferDto>;
    const merged = { ...offer.toObject(), ...sent } as Partial<CreateOfferDto>;
    this.validateSchedule(startsAt, endsAt, merged);
    // A deal mirrored from Foodbell ends when Foodbell says
    if (!options.fromSource) await this.assertEndStands(offer, { ...merged, endsAt } as Offer);
    this.assertPlanFeatures(
      plan,
      // An offer that already redeems with a code (e.g. imported from the business's website) keeps it on any plan.
      { ...merged, redemptionType: offer.redemptionType === RedemptionType.CODE ? undefined : merged.redemptionType },
      startsAt && startsAt.getTime() !== offer.startsAt?.getTime() ? startsAt : undefined,
    );

    const before = { status: offer.status, ...Object.fromEntries(CONTENT_FIELDS.map((f) => [f, (offer as unknown as Record<string, unknown>)[f]])), startsAt: offer.startsAt, endsAt: offer.endsAt };
    const content = { ...this.contentFrom(dto), ...titleFieldsFrom(dto, offer.toObject() as unknown as Offer) } as Record<string, unknown>;
    if (dto.displayLabel !== undefined || dto.discountType || dto.value !== undefined) {
      content.displayLabel = (dto.displayLabel?.trim() || defaultLabel({ discountType: (dto.discountType ?? offer.discountType) as DiscountType, value: dto.value ?? offer.value })).slice(0, DISPLAY_LABEL_MAX);
    }
    offer.set({ ...content, startsAt, endsAt });
    // Editing an imported offer makes it the merchant's: future scrapes only suggest changes. Not back to what the
    // website said before this edit, though.
    if (offer.origin === OfferOrigin.SCRAPER && !offer.settledFingerprint) offer.settledFingerprint = offer.contentFingerprint;
    takeOverAsMerchant(offer, ActorContext.current());
    offer.contentFingerprint = fingerprintOfPublishedOffer(offer);

    const previous = offer.status;
    const published = [OfferStatus.ACTIVE, OfferStatus.SCHEDULED, OfferStatus.PENDING, OfferStatus.REVISION_PENDING].includes(previous);
    if (dto.submit || published) {
      if (!published) await this.publishing.assertWithinLimit(business, plan, offer._id);
      const decision = await this.publishing.decide(business, offer, plan);
      offer.set({ status: decision.status, moderationFlags: decision.flags.length ? decision.flags : undefined, submitWhenVerified: decision.status === OfferStatus.DRAFT });
      if (decision.status !== OfferStatus.REJECTED) offer.set({ moderationNote: undefined, rejectReasonCode: undefined });
    } else if (previous === OfferStatus.REJECTED) {
      offer.status = OfferStatus.DRAFT;
    }
    await offer.save().catch((err) => {
      throw isDuplicateOffer(err) ? new ConflictException(DUPLICATE_OFFER_MESSAGE) : err;
    });
    await this.publishing.afterStatusChange(offer, previous);
    await this.audit.record({
      action: 'offer.updated',
      targetType: 'Offer',
      targetId: offer._id,
      before,
      after: { status: offer.status, ...content, startsAt, endsAt },
    });
    return { offer, decision: { status: offer.status, flags: offer.moderationFlags ?? [] } };
  }

  async submit(offerId: string, user: AuthUser, options: { reviewed?: boolean } = {}) {
    const { offer, business } = await this.loadManaged(offerId, user);
    if (![OfferStatus.DRAFT, OfferStatus.REJECTED].includes(offer.status)) throw new BadRequestException(`This offer is already ${offer.status}`);
    if (offer.endsAt && offer.endsAt < new Date()) throw new BadRequestException('This offer has already ended. Change the end date first.');
    const plan = await this.plans.planFor(business._id);
    await this.publishing.assertWithinLimit(business, plan, offer._id);
    const decision = await this.publishing.decide(business, offer, plan, options);
    const previous = offer.status;
    offer.set({
      status: decision.status,
      moderationFlags: decision.flags.length ? decision.flags : undefined,
      submitWhenVerified: decision.status === OfferStatus.DRAFT,
      moderationNote: undefined,
      rejectReasonCode: undefined,
    });
    await offer.save().catch((err) => {
      throw isDuplicateOffer(err) ? new ConflictException(DUPLICATE_OFFER_MESSAGE) : err;
    });
    await this.publishing.afterStatusChange(offer, previous);
    await this.audit.record({ action: 'offer.submitted', targetType: 'Offer', targetId: offer._id, before: { status: previous }, after: { status: offer.status, flags: decision.flags } });
    return { offer, decision };
  }

  async pause(offerId: string, user: AuthUser) {
    const { offer } = await this.loadManaged(offerId, user);
    if (![OfferStatus.ACTIVE, OfferStatus.SCHEDULED].includes(offer.status)) throw new BadRequestException('Only live or scheduled offers can be paused');
    const previous = offer.status;
    offer.status = OfferStatus.PAUSED;
    takeOverAsMerchant(offer, ActorContext.current());
    await offer.save();
    await this.publishing.afterStatusChange(offer, previous);
    await this.audit.record({ action: 'offer.paused', targetType: 'Offer', targetId: offer._id, before: { status: previous }, after: { status: offer.status } });
    return offer;
  }

  async resume(offerId: string, user: AuthUser) {
    const { offer, business } = await this.loadManaged(offerId, user);
    if (offer.status !== OfferStatus.PAUSED) throw new BadRequestException('Only paused offers can be resumed');
    if (offer.endsAt && offer.endsAt < new Date()) throw new BadRequestException('This offer has ended. Re-post it as a new draft.');
    const plan = await this.plans.planFor(business._id);
    await this.publishing.assertWithinLimit(business, plan, offer._id);
    offer.status = this.publishing.liveStatus(offer);
    takeOverAsMerchant(offer, ActorContext.current());
    await offer.save().catch((err) => {
      throw isDuplicateOffer(err) ? new ConflictException(DUPLICATE_OFFER_MESSAGE) : err;
    });
    await this.publishing.afterStatusChange(offer, OfferStatus.PAUSED);
    await this.audit.record({ action: 'offer.resumed', targetType: 'Offer', targetId: offer._id, before: { status: OfferStatus.PAUSED }, after: { status: offer.status } });
    return offer;
  }

  /** Duplicate, or re-post an expired offer: a new draft with the same content. */
  async duplicate(offerId: string, user: AuthUser) {
    const offer = Types.ObjectId.isValid(offerId) ? await this.offerModel.findById(offerId).lean() : null;
    if (!offer) throw new NotFoundException('Offer not found');
    const business = await this.access.load(String(offer.businessId), user, 'staff', { write: true });
    const content = Object.fromEntries([...CONTENT_FIELDS, ...DERIVED_FIELDS].map((f) => [f, (offer as unknown as Record<string, unknown>)[f]]).filter(([, v]) => v !== undefined));
    // A live original keeps its dedupe slot, so the copy needs different content until it is edited.
    const stillLive = ![OfferStatus.EXPIRED, OfferStatus.REMOVED, OfferStatus.REJECTED].includes(offer.status);
    const title = stillLive ? `${offer.title} (copy)`.slice(0, 120) : offer.title;
    const now = Date.now();
    const copy = await this.offerModel
      .create({
        ...content,
        title,
        businessId: business._id,
        status: OfferStatus.DRAFT,
        startsAt: offer.startsAt && offer.startsAt.getTime() > now ? offer.startsAt : undefined,
        endsAt: offer.endsAt && offer.endsAt.getTime() > now ? offer.endsAt : undefined,
        contentFingerprint: fingerprintOfPublishedOffer({ ...(offer as unknown as Offer), title }),
      })
      .catch((err) => {
        throw isDuplicateOffer(err) ? new ConflictException('An identical offer already exists. Edit it instead.') : err;
      });
    await this.audit.record({ action: 'offer.duplicated', targetType: 'Offer', targetId: copy._id, after: { from: String(offer._id), title } });
    return copy;
  }

  async remove(offerId: string, user: AuthUser) {
    const offer = Types.ObjectId.isValid(offerId) ? await this.offerModel.findById(offerId) : null;
    if (!offer) throw new NotFoundException('Offer not found');
    await this.access.load(String(offer.businessId), user, 'staff', { write: true });
    if (offer.status !== OfferStatus.EXPIRED) assertNotMirrored(offer);
    const before = { title: offer.title, status: offer.status };
    if (offer.origin === OfferOrigin.SCRAPER) {
      // Imported offers are kept as removed so the next scrape of the website doesn't bring them back.
      removeAsMerchant(offer, ActorContext.current());
      await offer.save();
    } else {
      await offer.deleteOne();
    }
    await recountActiveOffers(this.offerModel, this.businessModel, offer.businessId);
    await this.audit.record({ action: 'offer.deleted', targetType: 'Offer', targetId: offer._id, before });
    return { deleted: true };
  }
}
