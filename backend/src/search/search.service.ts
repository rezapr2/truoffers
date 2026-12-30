import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Business, BusinessDocument } from '../schemas/business.schema';
import { Offer, OfferDocument } from '../schemas/offer.schema';
import { Category, CategoryDocument } from '../schemas/category.schema';
import { BoostPlace, BusinessStatus, isVerifiedLevel, PromotionPlacement, PUBLIC_OFFER_STATUSES, VerificationLevel } from '../common/enums';
import { autocompletePostcodes, geocodePostcode, lookupPostcode, outwardCode, PlaceLookup, POSTCODE_START, reversePostcode } from '../common/postcode.util';
import { Area, AreaDocument } from '../schemas/taxonomy.schema';
import { flashDealsFrom, inFlashDays, stillOn } from '../common/offer-end';
import { PUBLIC_OFFER_PROJECTION, withPublicTitle } from '../common/public-offer';
import { shownNear } from '../common/search-radius';
import { isOpenNow } from '../opening-hours/open-now';
import { PlansService } from '../plans/plans.service';
import { BoostsService, inPlace, leadingOffers } from '../promotions/boosts.service';
import { PromotionsService } from '../promotions/promotions.service';

export interface SearchParams {
  postcode?: string;
  lat?: number;
  lng?: number;
  category?: string;
  /** The visitor's own limit; each takeaway's search radius applies whatever it is */
  radiusKm?: number;
  discountType?: string;
  delivery?: boolean;
  collection?: boolean;
  verifiedOnly?: boolean;
  limit?: number;
  sort?: SearchSort;
}

/** The Offers page's sort menu. Without one: promoted, open now, featured, verified, plan boost, nearest, best rated. */
export type SearchSort = 'nearest' | 'discount' | 'newest' | 'ending';

/**
 * Roughly how generous an offer is, so different kinds can be compared for "Biggest discount": a percentage as
 * itself, £ off against the minimum order (or a £20 order), a second item free as half off, freebies less.
 */
export function discountScore(offer: { discountType?: string; value?: number; minOrder?: number }): number {
  const value = offer.value ?? 0;
  switch (offer.discountType) {
    case 'percent':
    case 'collection_discount':
    case 'delivery_discount':
      return value <= 100 ? value : 0;
    case 'fixed':
      return Math.min(60, (value / Math.max(offer.minOrder || 20, 1)) * 100);
    case 'bogof':
    case 'multi_buy':
      return 50;
    case 'meal_deal':
    case 'free_item':
      return 20;
    case 'free_delivery':
      return 10;
    default:
      return 0;
  }
}

type NearbyBusiness = Business & { _id: Types.ObjectId; distanceMeters?: number };

@Injectable()
export class SearchService {
  constructor(
    @InjectModel(Business.name) private businessModel: Model<BusinessDocument>,
    @InjectModel(Offer.name) private offerModel: Model<OfferDocument>,
    @InjectModel(Category.name) private categoryModel: Model<CategoryDocument>,
    @InjectModel(Area.name) private areaModel: Model<AreaDocument>,
    private readonly plans: PlansService,
    private readonly promotions: PromotionsService,
    private readonly boosts: BoostsService,
  ) {}

  /**
   * What the search box suggests as someone types: postcodes (postcodes.io autocomplete), towns (our cities, and the
   * towns listed takeaways are in) and takeaways by name. A town carries a district to search offers from.
   */
  async suggest(raw: string) {
    const q = raw.trim().slice(0, 60);
    if (q.length < 2) return { postcodes: [], towns: [], takeaways: [] };
    const startsWith = new RegExp(`^${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
    const contains = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const [postcodes, areas, businessTowns, takeaways] = await Promise.all([
      POSTCODE_START.test(q) ? autocompletePostcodes(q) : Promise.resolve([] as string[]),
      this.areaModel.find({ name: startsWith, active: true }).select('name postcodeDistricts').sort({ sortOrder: 1 }).limit(5).lean(),
      this.businessModel.aggregate<{ _id: string; area?: string }>([
        { $match: { status: BusinessStatus.ACTIVE, town: startsWith } },
        { $group: { _id: '$town', area: { $first: '$postcodeArea' } } },
        { $limit: 5 },
      ]),
      this.businessModel
        .find({ status: BusinessStatus.ACTIVE, name: contains })
        .select('name slug town postcodeArea verificationLevel')
        .sort({ verificationLevel: -1, name: 1 })
        .limit(5)
        .lean(),
    ]);
    const towns = new Map<string, { name: string; area?: string }>();
    for (const a of areas) towns.set(a.name.toLowerCase(), { name: a.name, area: a.postcodeDistricts[0] });
    for (const t of businessTowns) if (t._id && !towns.has(t._id.toLowerCase())) towns.set(t._id.toLowerCase(), { name: t._id, area: t.area });
    return {
      postcodes,
      towns: [...towns.values()].filter((t) => t.area).slice(0, 5),
      takeaways: takeaways.map((b) => ({ name: b.name, slug: b.slug, town: b.town, area: b.postcodeArea })),
    };
  }

  /**
   * The place for a postcode or a position: "Leeds LS6" for the header's location pill. The town comes from
   * postcodes.io, or offline from the city whose districts include the postcode's.
   */
  async locate(input: { postcode?: string; lat?: number; lng?: number }) {
    let place: PlaceLookup | null = null;
    if (input.postcode?.trim()) {
      if (!/^[A-Z]{1,2}\d[A-Z\d]?(\s*\d[A-Z]{2})?$/i.test(input.postcode.trim())) throw new BadRequestException('Enter a UK postcode, e.g. LS6 1AA or LS6');
      place = await lookupPostcode(input.postcode);
    } else if (Number.isFinite(input.lat) && Number.isFinite(input.lng)) {
      place = await reversePostcode(input.lat!, input.lng!);
    } else {
      throw new BadRequestException('Enter a postcode');
    }
    if (!place) throw new NotFoundException('We couldn’t find that place. Check the postcode and try again.');
    const town = place.town ?? (await this.areaModel.findOne({ postcodeDistricts: place.area, active: true }).select('name').lean())?.name;
    return { ...place, town, label: [town, place.area].filter(Boolean).join(' ') };
  }

  /**
   * Spec: "Results rank promoted slots first, then verified businesses, then distance", with the plan's
   * ranking boost after verification (T5.3). Promoted results are labelled "Promoted". Takeaways open at the moment
   * come before the rest, whatever else ranks them; a sort the visitor picks decides instead.
   */
  async searchOffers(params: SearchParams) {
    let lng = params.lng;
    let lat = params.lat;
    let area: string | undefined;

    if ((lng == null || lat == null) && params.postcode) {
      const geo = await geocodePostcode(params.postcode);
      if (!geo) {
        throw new BadRequestException('We could not find that postcode. Try a full postcode like M14 5TQ.');
      }
      lng = geo.lng;
      lat = geo.lat;
      area = geo.area;
    }
    if (!area && params.postcode) area = outwardCode(params.postcode);

    // 1. Live businesses whose search radius reaches the visitor
    const businessFilter: Record<string, unknown> = { status: BusinessStatus.ACTIVE };
    if (params.verifiedOnly) businessFilter.verificationLevel = { $gte: VerificationLevel.VERIFIED };
    let category: CategoryDocument | null = null;
    if (params.category) {
      category = await this.categoryModel.findOne({ slug: params.category });
      if (category) businessFilter.categories = category._id;
    }

    let businesses: NearbyBusiness[];
    if (lng != null && lat != null) {
      businesses = await this.businessModel.aggregate([
        ...shownNear([lng, lat], businessFilter, params.radiusKm ? params.radiusKm * 1000 : undefined),
        { $limit: 200 },
      ]);
    } else {
      businesses = (await this.businessModel.find(businessFilter).limit(200).lean()) as NearbyBusiness[];
    }

    if (businesses.length === 0) {
      return { offers: [], flashDeals: [], businesses: [], searchedArea: area || null, count: 0 };
    }

    // 2. Their live offers
    const byId = new Map(businesses.map((b) => [String(b._id), b]));
    // Cuisines, for the card's illustration when there's no food photo
    const categoryIds = [...new Set(businesses.flatMap((b) => (b.categories ?? []).map(String)))];
    const categories = new Map(
      (await this.categoryModel.find({ _id: { $in: categoryIds } }).select('name slug emoji').lean()).map((c) => [String(c._id), c]),
    );
    const cuisinesOf = (b: NearbyBusiness) => (b.categories ?? []).map((id) => categories.get(String(id))).filter(Boolean);
    const now = new Date();
    const open = new Set(businesses.filter((b) => isOpenNow(b, now)).map((b) => String(b._id)));
    const openFirst = (a: unknown, b: unknown) => Number(open.has(String(b))) - Number(open.has(String(a)));
    const offerFilter: Record<string, unknown> = {
      businessId: { $in: businesses.map((b) => b._id) },
      status: { $in: PUBLIC_OFFER_STATUSES },
      $or: [{ endsAt: null }, { endsAt: { $gte: now } }],
    };
    if (params.discountType) offerFilter.discountType = params.discountType;
    if (params.delivery) offerFilter.delivery = true;
    if (params.collection) offerFilter.collection = true;

    const offers = await this.offerModel.find(offerFilter).select(PUBLIC_OFFER_PROJECTION).sort({ createdAt: -1 }).lean();

    // 3. Promoted slots: Top of search for the searched postcode area, Category feature for the cuisine in the
    // towns being shown. Offers an admin boosted come after them, so a paid slot is always where it was sold.
    const towns = [...new Set(businesses.map((b) => b.town).filter(Boolean) as string[])];
    const [topOfSearch, categoryFeature, paidFlashDeals, plans, boosts] = await Promise.all([
      area ? this.promotions.promotedOfferIds(PromotionPlacement.TOP_OF_SEARCH, { area }) : Promise.resolve([] as string[]),
      category ? this.promotions.promotedOfferIds(PromotionPlacement.CATEGORY_FEATURE, { categoryId: String(category._id), cities: towns }) : Promise.resolve([] as string[]),
      this.promotions.promotedOfferIds(PromotionPlacement.FLASH_DEAL),
      this.plans.plansFor(businesses.map((b) => b._id)),
      this.boosts.live(),
    ]);
    const offerById = new Map(offers.map((o) => [String(o._id), o]));
    const boosted = leadingOffers(boosts, { area, categoryId: category ? String(category._id) : undefined }).filter((id) => offerById.has(id) && stillOn(offerById.get(id)!, now));
    const promotedRank = new Map([...new Set([...topOfSearch, ...categoryFeature, ...boosted])].map((id, i) => [id, i]));
    const boostedFlash = inPlace(boosts, BoostPlace.FLASH)
      .map((b) => String(b.offerId))
      .filter((id) => offerById.has(id) && inFlashDays(offerById.get(id)!, now));

    const enriched = offers.map((o) => {
      const b = byId.get(String(o.businessId));
      const distanceMeters = b?.distanceMeters ?? null;
      const verified = isVerifiedLevel(b?.verificationLevel);
      const boost = plans.get(String(o.businessId))?.flags?.rankingBoost ?? 0;
      const promoted = promotedRank.has(String(o._id));
      return {
        ...withPublicTitle(o, b?.name),
        promoted,
        business: b
          ? {
              _id: b._id,
              name: b.name,
              slug: b.slug,
              town: b.town,
              postcodeArea: b.postcodeArea,
              verificationLevel: b.verificationLevel,
              isFoodbellClient: b.isFoodbellClient,
              reviews: b.reviews,
              logoUrl: b.logoUrl,
              coverUrl: b.coverUrl,
              photos: (b.photos ?? []).slice(0, 1),
              openingHours: b.openingHours,
              holidayHours: b.holidayHours,
              categories: cuisinesOf(b),
              orderUrl: b.orderUrl,
              phone: b.phone,
              distanceMiles: distanceMeters != null ? Math.round((distanceMeters / 1609.34) * 10) / 10 : null,
            }
          : null,
        rank: {
          discount: discountScore(o),
          created: (o as { createdAt?: Date }).createdAt?.getTime() ?? 0,
          ends: o.endsAt ? new Date(o.endsAt).getTime() : Number.POSITIVE_INFINITY,
          promoted: promoted ? promotedRank.get(String(o._id))! : Number.POSITIVE_INFINITY,
          featured: o.featured ? 1 : 0,
          verified: verified ? 1 : 0,
          boost,
          distance: distanceMeters ?? Number.POSITIVE_INFINITY,
          rating: b?.reviews?.rating ?? 0,
        },
      };
    });
    // Promoted offers stay first (labelled so) whatever the sort; on the default order, takeaways open now come next,
    // and among those the offers an admin marked Featured.
    const sorts: Record<SearchSort, (a: (typeof enriched)[number], b: (typeof enriched)[number]) => number> = {
      nearest: (a, b) => a.rank.distance - b.rank.distance,
      discount: (a, b) => b.rank.discount - a.rank.discount || a.rank.distance - b.rank.distance,
      newest: (a, b) => b.rank.created - a.rank.created,
      ending: (a, b) => a.rank.ends - b.rank.ends || a.rank.distance - b.rank.distance,
    };
    const chosen = params.sort && sorts[params.sort];
    enriched.sort(
      (a, b) =>
        a.rank.promoted - b.rank.promoted ||
        (chosen ? chosen(a, b) : openFirst(a.businessId, b.businessId) || b.rank.featured - a.rank.featured) ||
        b.rank.verified - a.rank.verified ||
        b.rank.boost - a.rank.boost ||
        a.rank.distance - b.rank.distance ||
        b.rank.rating - a.rank.rating,
    );

    const limit = Math.min(100, params.limit || 40);
    const found = enriched.map(({ rank: _rank, ...offer }) => offer);
    return {
      offers: found.slice(0, limit),
      // From the same takeaways and filters as the results, so every flash deal is one the visitor can use
      flashDeals: flashDealsFrom(found, [...new Set([...paidFlashDeals, ...boostedFlash])], now),
      businesses: businesses
        .slice()
        .sort(
          (a, b) =>
            openFirst(a._id, b._id) ||
            Number(isVerifiedLevel(b.verificationLevel)) - Number(isVerifiedLevel(a.verificationLevel)) ||
            (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0),
        )
        .slice(0, 30)
        .map((b) => ({
          _id: b._id,
          name: b.name,
          slug: b.slug,
          town: b.town,
          postcodeArea: b.postcodeArea,
          verificationLevel: b.verificationLevel,
          claimState: (b.verificationLevel ?? 0) >= VerificationLevel.VERIFIED ? 'verified' : b.verificationLevel === VerificationLevel.CLAIM_PENDING ? 'in_review' : 'unclaimed',
          isFoodbellClient: b.isFoodbellClient,
          reviews: b.reviews,
          logoUrl: b.logoUrl,
          activeOfferCount: b.activeOfferCount,
          location: b.location,
          distanceMiles: b.distanceMeters != null ? Math.round((b.distanceMeters / 1609.34) * 10) / 10 : null,
        })),
      searchedArea: area || null,
      count: enriched.length,
    };
  }
}
