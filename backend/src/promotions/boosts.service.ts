import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { BoostPlace, BusinessStatus, OfferStatus, PromotionStatus, PUBLIC_OFFER_STATUSES } from '../common/enums';
import { allClaimed, FLASH_BOOST_DAYS, inFlashDays, lastUsable } from '../common/offer-end';
import { siteUrl } from '../platform/email.service';
import { NotificationsService } from '../platform/notifications.service';
import { LONDON } from '../scraper/extraction/london-time';
import { AuditService } from '../scraper/audit/audit.service';
import { Boost, BoostDocument } from '../schemas/boost.schema';
import { Business, BusinessDocument } from '../schemas/business.schema';
import { Offer, OfferDocument } from '../schemas/offer.schema';
import { Promotion, PromotionDocument } from '../schemas/promotion.schema';

const DAY = 24 * 3600_000;
const DISTRICT = /^[A-Z]{1,2}\d[A-Z\d]?$/;
const PLACES = Object.values(BoostPlace);

export type LiveBoost = Boost & { _id: Types.ObjectId; createdAt?: Date };

export interface BoostInput {
  businessId: string;
  offerId?: string;
  places: BoostPlace[];
  everyone?: boolean;
  areas?: string[];
  categoryIds?: string[];
  /** Left out: now */
  startsAt?: string;
  endsAt: string;
  note?: string;
  tellOwner?: boolean;
}

/** Where a boost shows, in the words its owner reads. */
const PLACE_WORDS: Record<BoostPlace, string> = {
  [BoostPlace.HOMEPAGE]: 'the homepage',
  [BoostPlace.OFFERS]: 'the top of the offers page',
  [BoostPlace.CUISINE]: 'the top of your cuisine',
  [BoostPlace.FLASH]: 'Flash deals',
  [BoostPlace.TAKEAWAYS]: 'the top of the takeaways page',
};

const inWords = (items: string[]) => (items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);
const ukDay = (at: Date) => at.toLocaleDateString('en-GB', { timeZone: LONDON, weekday: 'long', day: 'numeric', month: 'long' });

/** A place's boosts in the order they show: as an admin arranged them, then the rest, oldest first. */
export function inPlace<T extends Pick<Boost, 'places' | 'order'> & { _id: Types.ObjectId }>(boosts: T[], place: BoostPlace): T[] {
  const turn = (b: T) => b.order?.[place] ?? Number.POSITIVE_INFINITY;
  return boosts
    .filter((b) => b.places.includes(place))
    .sort((a, b) => (turn(a) === turn(b) ? String(a._id).localeCompare(String(b._id)) : turn(a) - turn(b)));
}

/** Offers boosted to the top of a list of offers: near a postcode district, or everywhere without one, and by cuisine when one is picked. */
export function leadingOffers(boosts: LiveBoost[], { area, categoryId }: { area?: string; categoryId?: string }): string[] {
  const here = inPlace(boosts, BoostPlace.OFFERS).filter((b) => !b.areas?.length || (!!area && b.areas.includes(area.toUpperCase())));
  const byCuisine = categoryId ? inPlace(boosts, BoostPlace.CUISINE).filter((b) => !b.categoryIds?.length || b.categoryIds.some((id) => String(id) === categoryId)) : [];
  return [...new Set([...here, ...byCuisine].map((b) => String(b.offerId)))];
}

/** /admin/promotions → Boosts, and what the public pages need to know about the ones running now. */
@Injectable()
export class BoostsService {
  constructor(
    @InjectModel(Boost.name) readonly boosts: Model<BoostDocument>,
    @InjectModel(Business.name) private readonly businesses: Model<BusinessDocument>,
    @InjectModel(Offer.name) private readonly offers: Model<OfferDocument>,
    @InjectModel(Promotion.name) private readonly promotions: Model<PromotionDocument>,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  /** Every boost running now; there are only ever a handful. */
  live(now = new Date()): Promise<LiveBoost[]> {
    return this.boosts.find({ stoppedAt: null, startsAt: { $lte: now }, endsAt: { $gt: now } }).lean<LiveBoost[]>();
  }

  // ---------------------------------------------------------------------------------------------------
  // Admin
  // ---------------------------------------------------------------------------------------------------

  /** Boosts running or still to start (or the last ones that are over), and what shows in each place now, in order. */
  async list(past = false) {
    const now = new Date();
    const current = { stoppedAt: null, endsAt: { $gt: now } };
    const rows = await this.boosts
      .find(past ? { $or: [{ stoppedAt: { $ne: null } }, { endsAt: { $lte: now } }] } : current)
      .sort(past ? { endsAt: -1 } : { startsAt: 1 })
      .limit(past ? 100 : 500)
      .populate<{ businessId: (Business & { _id: Types.ObjectId }) | null }>('businessId', 'name slug town postcode postcodeArea status isFoodbellClient categories')
      .populate<{ offerId: (Offer & { _id: Types.ObjectId }) | null }>('offerId', 'title displayLabel status startsAt endsAt eligibleWeekdays dailyStartTime dailyEndTime maxRedemptions redemptionCount')
      .populate('categoryIds', 'name slug')
      .populate('createdBy', 'name')
      .lean();
    const boosts = rows.map((b) => {
      const status = b.stoppedAt ? 'stopped' : b.endsAt <= now ? 'ended' : b.startsAt > now ? 'scheduled' : 'live';
      return { ...b, status, hidden: past ? {} : this.whyHidden(b, now) };
    });
    if (past) return { boosts };
    const running = boosts.filter((b) => b.status === 'live');
    const paid = await this.promotions
      .find({ productKey: { $exists: true }, status: PromotionStatus.ACTIVE, startsAt: { $lte: now }, endsAt: { $gt: now } })
      .select('productKey scope businessId offerId source endsAt')
      .sort({ createdAt: 1 })
      .populate('businessId', 'name')
      .populate('offerId', 'title')
      .populate('scope.categoryId', 'name')
      .lean();
    return { boosts, paid, lineup: Object.fromEntries(PLACES.map((place) => [place, inPlace(running, place).map((b) => String(b._id))])) };
  }

  /** Why customers don't see a boost in some of its places, so an admin never thinks it shows when it doesn't. Read after "Not showing: ". */
  private whyHidden(
    boost: Pick<Boost, 'places' | 'startsAt'> & { businessId: Pick<Business, 'status' | 'categories'> | null; offerId?: Offer | null },
    now: Date,
  ): Partial<Record<BoostPlace, string>> {
    const at = boost.startsAt > now ? boost.startsAt : now;
    const { businessId: business, offerId: offer } = boost;
    const why = (place: BoostPlace): string | null => {
      if (business?.status !== BusinessStatus.ACTIVE) return 'the takeaway isn’t live on the site';
      if (place === BoostPlace.TAKEAWAYS) return null;
      if (!offer) return 'the offer was deleted';
      const last = lastUsable(offer);
      if (last && last <= at) return 'the offer has ended';
      if (offer.status === OfferStatus.SCHEDULED) {
        if (offer.startsAt && offer.startsAt > at) return `the offer starts on ${ukDay(offer.startsAt)}`;
      } else if (!PUBLIC_OFFER_STATUSES.includes(offer.status)) return 'the offer isn’t live';
      if (allClaimed(offer)) return 'every redemption of the offer has been claimed';
      if (place === BoostPlace.CUISINE && !business.categories?.length) return 'the takeaway has no cuisine set';
      if (place === BoostPlace.FLASH) {
        if (!last) return 'the offer has no end date now';
        if (!inFlashDays(offer, at)) return `it joins on ${ukDay(new Date(last.getTime() - FLASH_BOOST_DAYS * DAY))}, for the offer’s last ${FLASH_BOOST_DAYS} days`;
      }
      return null;
    };
    return Object.fromEntries(boost.places.map((place) => [place, why(place)]).filter(([, reason]) => reason));
  }

  async create(input: BoostInput, adminId: string) {
    const fields = await this.checked(input);
    const boost = await this.boosts.create({ ...fields, businessId: new Types.ObjectId(input.businessId), createdBy: new Types.ObjectId(adminId) });
    await this.audit.record({ action: 'boost.created', targetType: 'Boost', targetId: boost._id, after: { business: input.businessId, ...this.forAudit(boost) }, note: input.note });
    await this.announceLive(boost);
    return boost;
  }

  /** Everything but the takeaway can change while it runs: the offer, the places and who sees them, and the end. */
  async update(id: string, input: Omit<BoostInput, 'businessId'>) {
    const boost = await this.load(id);
    const before = this.forAudit(boost);
    boost.set(await this.checked({ ...input, businessId: String(boost.businessId) }, boost));
    await boost.save();
    await this.audit.record({ action: 'boost.updated', targetType: 'Boost', targetId: boost._id, before, after: this.forAudit(boost), note: input.note });
    await this.announceLive(boost);
    return boost;
  }

  async stop(id: string) {
    const boost = await this.load(id);
    boost.stoppedAt = new Date();
    await boost.save();
    await this.audit.record({ action: 'boost.stopped', targetType: 'Boost', targetId: boost._id, before: this.forAudit(boost) });
    await this.announceEnded(boost);
    return boost;
  }

  /** The order of a place's running boosts. Any the admin's page didn't know about yet keep their turn after these. */
  async reorder(place: BoostPlace, ids: string[]) {
    const running = inPlace(await this.live(), place).map((b) => String(b._id));
    const before = [...running];
    const wanted = [...new Set([...ids.filter((id) => running.includes(id)), ...running])];
    if (wanted.length) await this.boosts.bulkWrite(wanted.map((id, i) => ({ updateOne: { filter: { _id: new Types.ObjectId(id) }, update: { $set: { [`order.${place}`]: i } } } })));
    await this.audit.record({ action: 'boost.reordered', targetType: 'BoostPlace', targetId: place, before: { order: before }, after: { order: wanted } });
    return wanted;
  }

  private async load(id: string) {
    const boost = Types.ObjectId.isValid(id) ? await this.boosts.findById(id) : null;
    if (!boost) throw new NotFoundException('Boost not found');
    if (boost.stoppedAt || boost.endsAt <= new Date()) throw new BadRequestException('This boost is over. Start a new one instead.');
    return boost;
  }

  private forAudit(b: Boost) {
    return {
      offer: b.offerId && String(b.offerId),
      places: [...b.places],
      everyone: b.everyone,
      areas: [...b.areas],
      cuisines: b.categoryIds.map(String),
      startsAt: b.startsAt,
      endsAt: b.endsAt,
    };
  }

  /** What a boost is saved with, once it's sure to show in every place chosen. */
  private async checked(input: BoostInput, current?: BoostDocument) {
    const now = new Date();
    const places = PLACES.filter((p) => input.places.includes(p));
    if (!places.length) throw new BadRequestException('Choose at least one place to show it');
    const business = Types.ObjectId.isValid(input.businessId) ? await this.businesses.findById(input.businessId).select('name status categories').lean() : null;
    if (!business) throw new NotFoundException('Takeaway not found');
    if (business.status !== BusinessStatus.ACTIVE) throw new BadRequestException(`${business.name} isn’t live on the site, so a boost wouldn’t show`);

    const wantedStart = input.startsAt ? new Date(input.startsAt) : now;
    const startsAt = current && current.startsAt <= now ? current.startsAt : wantedStart > now ? wantedStart : now;
    const endsAt = new Date(input.endsAt);
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) throw new BadRequestException('Choose when it starts and ends');
    if (endsAt <= startsAt || endsAt <= now) throw new BadRequestException('Choose an end that’s later than the start');
    if (endsAt.getTime() - startsAt.getTime() > 366 * DAY) throw new BadRequestException('A boost can run for a year at most');

    const needsOffer = places.some((p) => p !== BoostPlace.TAKEAWAYS);
    const offer = needsOffer && input.offerId && Types.ObjectId.isValid(input.offerId) ? await this.offers.findOne({ _id: input.offerId, businessId: business._id }).lean() : null;
    if (needsOffer) {
      if (!offer) throw new BadRequestException('Choose one of this takeaway’s offers');
      if (offer.status !== OfferStatus.SCHEDULED && !PUBLIC_OFFER_STATUSES.includes(offer.status)) throw new BadRequestException('Only live or scheduled offers can be boosted');
      const last = lastUsable(offer);
      if (last && last <= startsAt) throw new BadRequestException('The offer ends before the boost would start');
      if (offer.startsAt && offer.startsAt >= endsAt) throw new BadRequestException('The offer starts after the boost would end');
      if (places.includes(BoostPlace.FLASH)) {
        if (!last) throw new BadRequestException('Flash deals are about to end, and this offer has no end date. Give it one, or leave out Flash deals.');
        const joins = new Date(last.getTime() - FLASH_BOOST_DAYS * DAY);
        if (joins >= endsAt) throw new BadRequestException(`An offer can be a flash deal in its last ${FLASH_BOOST_DAYS} days, so this one would only join on ${ukDay(joins)}, after the boost ends`);
      }
    }

    const areas = places.includes(BoostPlace.OFFERS) ? [...new Set((input.areas ?? []).map((a) => a.toUpperCase().replace(/\s+/g, '')).filter(Boolean))] : [];
    const wrong = areas.find((a) => !DISTRICT.test(a));
    if (wrong) throw new BadRequestException(`“${wrong}” isn’t a postcode area. Use the first part of a postcode, such as M14.`);

    const own = (business.categories ?? []).map(String);
    const cuisines = places.includes(BoostPlace.CUISINE) ? [...new Set(input.categoryIds ?? [])] : [];
    if (places.includes(BoostPlace.CUISINE) && !own.length) throw new BadRequestException(`${business.name} has no cuisine set. Add one to its listing first, or leave out Cuisine.`);
    if (cuisines.some((id) => !own.includes(id))) throw new BadRequestException(`Choose from ${business.name}’s own cuisines`);

    const offerPlaces = places.filter((p) => p !== BoostPlace.TAKEAWAYS);
    const clash = await this.boosts.exists({
      _id: { $ne: current?._id },
      businessId: business._id,
      stoppedAt: null,
      startsAt: { $lt: endsAt },
      endsAt: { $gt: startsAt > now ? startsAt : now },
      $or: [...(offer ? [{ offerId: offer._id, places: { $in: offerPlaces } }] : []), ...(places.includes(BoostPlace.TAKEAWAYS) ? [{ places: BoostPlace.TAKEAWAYS }] : [])],
    });
    if (clash) throw new ConflictException({ message: 'There is already a boost for this in one of those places at that time. Change that one instead.', code: 'already_boosted' });

    return {
      // `null` takes off an offer that was there before
      offerId: offer?._id ?? null,
      places,
      everyone: places.includes(BoostPlace.HOMEPAGE) && !!input.everyone,
      areas,
      categoryIds: cuisines.map((id) => new Types.ObjectId(id)),
      startsAt,
      endsAt,
      note: input.note?.trim() || undefined,
      tellOwner: input.tellOwner ?? current?.tellOwner ?? true,
    };
  }

  // ---------------------------------------------------------------------------------------------------
  // The takeaway
  // ---------------------------------------------------------------------------------------------------

  /** A takeaway's boosts, for its owner's Promote page: no admin notes. */
  forBusiness(businessId: Types.ObjectId) {
    return this.boosts
      .find({ businessId })
      .select('offerId places startsAt endsAt stoppedAt')
      .sort({ startsAt: -1 })
      .limit(20)
      .populate('offerId', 'title')
      .lean();
  }

  /** Tells the owner once, when it starts; does nothing before then or when the admin chose not to. */
  async announceLive(boost: BoostDocument) {
    const now = new Date();
    if (!boost.tellOwner || boost.stoppedAt || boost.startsAt > now || boost.endsAt <= now) return;
    // Claimed first, so two servers never both tell them
    if (!(await this.boosts.findOneAndUpdate({ _id: boost._id, liveNotifiedAt: null }, { $set: { liveNotifiedAt: now } }))) return;
    const { name, what } = await this.subject(boost);
    const endsOn = ukDay(boost.endsAt);
    const places = inWords(boost.places.map((p) => PLACE_WORDS[p]));
    await this.notifications.notifyBusiness(boost.businessId, {
      type: 'promotion_live',
      title: 'We’re promoting you',
      body: `${what} is promoted on ${places} until ${endsOn}.`,
      link: '/dashboard/promote',
      email: { template: 'boost_live', vars: { businessName: name, what, places, endsOn, link: siteUrl('/dashboard/promote') } },
    }, 'owners');
  }

  async announceEnded(boost: BoostDocument) {
    const claimed = await this.boosts.findOneAndUpdate({ _id: boost._id, liveNotifiedAt: { $ne: null }, endedNotifiedAt: null }, { $set: { endedNotifiedAt: new Date() } });
    if (!claimed) return;
    const { name, what } = await this.subject(boost);
    await this.notifications.notifyBusiness(boost.businessId, {
      type: 'promotion_ended',
      title: 'Your promotion has ended',
      body: `${what} is no longer promoted. You can book your own spot on the Promote page.`,
      link: '/dashboard/promote',
      email: { template: 'boost_ended', vars: { businessName: name, what, link: siteUrl('/dashboard/promote') } },
    }, 'owners');
  }

  private async subject(boost: Boost) {
    const [business, offer] = await Promise.all([
      this.businesses.findById(boost.businessId).select('name').lean(),
      boost.offerId ? this.offers.findById(boost.offerId).select('title').lean() : null,
    ]);
    const name = business?.name ?? 'Your takeaway';
    return { name, what: offer ? `“${offer.title}”` : name };
  }

  /** Every few minutes: tell owners about boosts that have started or run out since. */
  async announceDue() {
    const now = new Date();
    const [started, ended] = await Promise.all([
      this.boosts.find({ stoppedAt: null, tellOwner: true, liveNotifiedAt: null, startsAt: { $lte: now }, endsAt: { $gt: now } }),
      this.boosts.find({ liveNotifiedAt: { $ne: null }, endedNotifiedAt: null, endsAt: { $lte: now } }),
    ]);
    for (const boost of started) await this.announceLive(boost);
    for (const boost of ended) await this.announceEnded(boost);
    return { started: started.length, ended: ended.length };
  }
}
