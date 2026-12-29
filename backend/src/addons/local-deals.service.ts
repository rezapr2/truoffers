import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import { unsubscribeLink } from '../campaigns/campaigns.service';
import { BusinessStatus, isVerifiedLevel, PUBLIC_OFFER_STATUSES, STAFF_ROLES } from '../common/enums';
import { DEFAULT_DEALS_PER_WEEK, FIRST_DEALS_WORDING, inDealsHours, localDealsPoint, MAX_DEALS_PER_WEEK, postcodeDistrict } from '../common/local-deals';
import { lastUsable, stillOn } from '../common/offer-end';
import { offerSlug } from '../common/public-offer';
import { DEFAULT_SEARCH_RADIUS_MILES, METRES_PER_MILE } from '../common/search-radius';
import { EmailService, siteUrl } from '../platform/email.service';
import { PushService } from '../platform/push.service';
import { londonWeekday } from '../scraper/extraction/london-time';
import { AddonOrder, AddonOrderDocument, AddonOrderStatus } from '../schemas/addon.schema';
import { Business, BusinessDocument } from '../schemas/business.schema';
import { Offer, OfferDocument } from '../schemas/offer.schema';
import { User, UserDocument, UserStatus } from '../schemas/user.schema';

const DAY = 24 * 3600_000;
const EARTH_METRES = 6_378_100;
// Small, because an admin can stop an alert between two batches
const BATCH = 20;
const LOCK_MS = 5 * 60_000;
/** An alert that couldn't start by this long after its time is refunded instead: "tonight" is no use tomorrow. */
export const LATEST_START_MS = 3 * 3600_000;

type DealOffer = Pick<Offer, 'title' | 'displayLabel' | 'status' | 'startsAt' | 'endsAt' | 'eligibleWeekdays' | 'dailyStartTime' | 'dailyEndTime' | 'maxRedemptions' | 'redemptionCount'>;
type Shop = Pick<Business, 'members' | 'ownerId' | 'location' | 'searchRadiusMiles'>;

/** Set by an admin on the product: the fewest people an alert is sold for, and the most a person gets in 7 days. */
export interface AlertRules {
  minReach: number;
  perWeek: number;
}

/** A postcode district to keep to, and whether it is a trial that only the takeaway's team and our staff may get. */
export interface AlertTarget {
  area?: string;
  test?: boolean;
}

/** How a finished alert went, or why it didn't go out (the owner sees the reason, and gets their money back). */
export type AlertOutcome = { reached: number; problem?: string } | null;

/** Why an offer can't be sent at a time, or null when it can. */
export function offerProblem(offer: DealOffer | null | undefined, at: Date): string | null {
  if (!offer || !PUBLIC_OFFER_STATUSES.includes(offer.status)) return 'The deal isn’t live';
  if (offer.startsAt && offer.startsAt > at) return 'The deal hasn’t started by then';
  const last = lastUsable(offer);
  if (last && last <= at) return 'The deal has ended by then';
  if (!stillOn(offer, at)) return 'The deal has all been claimed';
  if (offer.eligibleWeekdays?.length && !offer.eligibleWeekdays.includes(londonWeekday(at))) return 'The deal can’t be used on that day';
  return null;
}

/**
 * Who gets a "Quiet-day alert", and sending it. Only people who turned on local deals, whose own postcode is inside the
 * takeaway's search radius (and in the district it picked), never more in any 7 days than the admin's limit or the one
 * they agreed to. It goes to their phone or browser when they have push on, otherwise by email, says it was paid for,
 * and can be turned off from where they read it.
 */
@Injectable()
export class LocalDealsService implements OnModuleInit {
  private readonly logger = new Logger(LocalDealsService.name);

  constructor(
    @InjectModel(AddonOrder.name) private readonly orders: Model<AddonOrderDocument>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(Business.name) private readonly businesses: Model<BusinessDocument>,
    @InjectModel(Offer.name) private readonly offers: Model<OfferDocument>,
    private readonly push: PushService,
    private readonly email: EmailService,
  ) {}

  /** Customers who said yes before the wording was kept all saw the first one. */
  async onModuleInit() {
    await this.users.updateMany(
      { localDeals: true, localDealsWording: { $exists: false } },
      { $set: { localDealsWording: FIRST_DEALS_WORDING, localDealsPerWeek: DEFAULT_DEALS_PER_WEEK } },
      { timestamps: false },
    );
  }

  radiusMiles(business: Pick<Business, 'searchRadiusMiles'>): number {
    return business.searchRadiusMiles ?? DEFAULT_SEARCH_RADIUS_MILES;
  }

  /** The fewest people an alert goes to. A trial goes to the few people testing it. */
  least(rules: AlertRules, target: AlertTarget): number {
    return target.test ? 1 : Math.max(1, rules.minReach);
  }

  /** Fewer in the 7 days before `at` than the limit now, or the one they agreed to when that is lower. */
  private underLimit(at: Date, perWeek: number): FilterQuery<UserDocument> {
    const since = new Date(at.getTime() - 7 * DAY);
    const recent = { $filter: { input: { $ifNull: ['$localDealsSentAt', []] }, cond: { $gt: ['$$this', since] } } };
    return { $expr: { $lt: [{ $size: recent }, { $min: [perWeek, { $ifNull: ['$localDealsPerWeek', DEFAULT_DEALS_PER_WEEK] }] }] } };
  }

  /** The people an alert sent at `at` could reach, or null when the takeaway has no position. */
  private audience(shop: Shop, at: Date, perWeek: number, { area, test }: AlertTarget): FilterQuery<UserDocument> | null {
    const point = shop.location?.coordinates;
    if (point?.length !== 2) return null;
    const team = [...(shop.members ?? []).map((m) => m.userId), shop.ownerId].filter((id): id is Types.ObjectId => !!id);
    return {
      ...(test ? { $or: [{ _id: { $in: team } }, { role: { $in: STAFF_ROLES } }] } : { _id: { $nin: team } }),
      localDeals: true,
      status: UserStatus.ACTIVE,
      // Someone could have typed another person's address
      emailVerifiedAt: { $exists: true },
      localDealsPoint: { $geoWithin: { $centerSphere: [point, (this.radiusMiles(shop) * METRES_PER_MILE) / EARTH_METRES] } },
      ...(area ? { localDealsArea: area } : {}),
      ...this.underLimit(at, perWeek),
    };
  }

  /** How many an alert could reach: in all, and in each postcode district with enough people to sell it for. */
  async reach(shop: Shop, at: Date, rules: AlertRules, target: AlertTarget = {}): Promise<{ total: number; areas: { area: string; people: number }[] }> {
    const filter = this.audience(shop, at, rules.perWeek, target);
    if (!filter) return { total: 0, areas: [] };
    const districts = await this.users.aggregate<{ _id: string | null; people: number }>([{ $match: filter }, { $group: { _id: '$localDealsArea', people: { $sum: 1 } } }, { $sort: { people: -1, _id: 1 } }]);
    const least = this.least(rules, target);
    return {
      total: districts.reduce((sum, d) => sum + d.people, 0),
      areas: districts.filter((d) => d._id && d.people >= least).map((d) => ({ area: d._id!, people: d.people })),
    };
  }

  /** How many customers can be sent paid alerts, by postcode district. */
  async optedInByArea() {
    const agreed = { localDeals: true, status: UserStatus.ACTIVE };
    const [districts, unconfirmed] = await Promise.all([
      this.users.aggregate<{ _id: string; people: number; new7d: number }>([
        { $match: { ...agreed, emailVerifiedAt: { $exists: true } } },
        { $group: { _id: { $ifNull: ['$localDealsArea', ''] }, people: { $sum: 1 }, new7d: { $sum: { $cond: [{ $gt: ['$localDealsConsentAt', new Date(Date.now() - 7 * DAY)] }, 1, 0] } } } },
        { $sort: { people: -1, _id: 1 } },
      ]),
      this.users.countDocuments({ ...agreed, emailVerifiedAt: { $exists: false } }),
    ]);
    const sum = (key: 'people' | 'new7d') => districts.reduce((n, d) => n + d[key], 0);
    return {
      total: sum('people'),
      new7d: sum('new7d'),
      // Said yes, but haven't confirmed their email, so nothing is sent to them yet
      unconfirmed,
      areas: districts.map((d) => ({ area: d._id || null, people: d.people, new7d: d.new7d })),
    };
  }

  /**
   * Sends a due alert, or carries on with one that was interrupted. Null when it isn't due or something else is sending
   * it. `now` is the time to act as if it is, for tests.
   */
  async process(id: Types.ObjectId | string, rules: AlertRules, now = new Date()): Promise<AlertOutcome> {
    const began = Date.now();
    const clock = () => new Date(now.getTime() + Date.now() - began);
    const order = await this.orders.findOneAndUpdate(
      {
        _id: id,
        kind: 'alert',
        $or: [
          { status: AddonOrderStatus.SCHEDULED, sendAt: { $lte: now } },
          { status: AddonOrderStatus.SENDING, lockedUntil: { $lt: now } },
        ],
      },
      { $set: { status: AddonOrderStatus.SENDING, lockedUntil: new Date(now.getTime() + LOCK_MS) } },
      { new: true },
    );
    if (!order) return null;
    const [business, offer] = await Promise.all([this.businesses.findById(order.businessId).lean(), this.offers.findOne({ _id: order.offerId, businessId: order.businessId }).lean()]);
    const target = { area: order.area, test: order.test };
    const people = business && this.audience(business, now, rules.perWeek, target);

    if (!order.startedAt) {
      const notSent = (problem: string) => ({ reached: 0, problem });
      if (now.getTime() - order.sendAt!.getTime() > LATEST_START_MS || !inDealsHours(now)) return notSent('We couldn’t send it at the time you picked');
      if (!business || business.status !== BusinessStatus.ACTIVE || business.frozen) return notSent('Your listing isn’t live');
      if (!isVerifiedLevel(business.verificationLevel)) return notSent('Your business isn’t verified any more');
      const problem = offerProblem(offer, now);
      if (problem) return notSent(problem);
      const audience = people ? await this.users.countDocuments(people) : 0;
      if (audience < this.least(rules, target)) return notSent('Too few people nearby could get it');
      await this.orders.updateOne({ _id: order._id }, { $set: { startedAt: now, audience } });
    }

    let { cursor } = order;
    // An interrupted alert stops where it is once the deal has gone or it is too late in the evening
    while (business && offer && people && inDealsHours(clock()) && !offerProblem(offer, clock())) {
      const batch = await this.users
        .find(cursor ? { $and: [people, { _id: { $gt: cursor } }] } : people)
        .sort({ _id: 1 })
        .limit(BATCH)
        .select('email localDealsPerWeek')
        .lean();
      if (!batch.length) break;
      const sent = { push: 0, email: 0 };
      for (const user of batch) {
        if (!(await this.claim(user._id, order._id, clock(), rules.perWeek))) continue;
        const channel = await this.deliver(user, order, business, offer, Math.min(rules.perWeek, user.localDealsPerWeek ?? DEFAULT_DEALS_PER_WEEK));
        if (channel) sent[channel]++;
        else await this.users.updateOne({ _id: user._id, lastLocalDeal: order._id }, { $pop: { localDealsSentAt: -1 } });
      }
      cursor = batch[batch.length - 1]._id;
      const at = await this.orders.findOneAndUpdate(
        { _id: order._id },
        { $inc: { sentPush: sent.push, sentEmail: sent.email }, $set: { cursor, lockedUntil: new Date(clock().getTime() + LOCK_MS) } },
        { new: true, projection: 'status' },
      );
      // An admin stopped it
      if (at?.status !== AddonOrderStatus.SENDING) break;
    }
    const done = await this.orders.findById(order._id).select('sentPush sentEmail').lean();
    return { reached: (done?.sentPush ?? 0) + (done?.sentEmail ?? 0) };
  }

  /**
   * Takes one of the person's weekly deals, or returns false when they've had their share, had this one already or
   * turned local deals off meanwhile. One conditional update, so two alerts at once can't both take the last.
   */
  async claim(userId: Types.ObjectId, orderId: Types.ObjectId, at: Date, perWeek = DEFAULT_DEALS_PER_WEEK): Promise<boolean> {
    const taken = await this.users.updateOne(
      { _id: userId, localDeals: true, status: UserStatus.ACTIVE, lastLocalDeal: { $ne: orderId }, ...this.underLimit(at, perWeek) },
      // One more than the highest limit is kept, so a failed send can be handed back
      { $push: { localDealsSentAt: { $each: [at], $position: 0, $slice: MAX_DEALS_PER_WEEK + 1 } }, $set: { lastLocalDeal: orderId } },
      { timestamps: false },
    );
    return taken.modifiedCount > 0;
  }

  /** To their devices when they have push on, otherwise by email. Null when neither worked. */
  private async deliver(
    user: { _id: Types.ObjectId; email: string },
    order: AddonOrderDocument,
    business: Pick<Business, 'name' | 'slug'>,
    offer: DealOffer & { _id: Types.ObjectId },
    perWeek: number,
  ): Promise<'push' | 'email' | null> {
    const offerId = String(offer._id);
    const alertId = String(order._id);
    const userId = String(user._id);
    // `alert` counts what this alert led to, for the owner's report. It says nothing about who opened it
    const url = `/offer/${offerId}-${offerSlug(offer.title, business.name)}?alert=${alertId}`;
    const headline = `${offer.displayLabel?.trim() || 'A deal'} at ${business.name}`;
    const offUrl = unsubscribeLink(userId, 'deals');
    const devices = await this.push.sendToUser(user._id, {
      title: headline,
      body: `${offer.title} · Promoted, near you`,
      url,
      tag: `deal-${alertId}`,
      appChannel: 'nearby_offers',
      appData: { type: 'offer', offerId, businessSlug: business.slug, alertId },
      offUrl,
    });
    if (devices) return 'push';
    const { status } = await this.email.sendDirect({
      to: user.email,
      label: `addon:${alertId}`,
      subject: `${headline}, near you`,
      body: `${offer.title}\n\n${siteUrl(url)}\n\nPromoted: ${business.name} paid to send you this deal.`,
      because: `you said yes to alerts about deals near you. You get at most ${perWeek} a week`,
      unsubscribeUrl: offUrl,
      oneClickUrl: unsubscribeLink(userId, 'deals', true),
    });
    return status === 'failed' ? null : 'email';
  }

  /** People who said yes, or moved, while their postcode couldn't be looked up, or before its district was kept. */
  async locateMissing(limit = 50): Promise<number> {
    const waiting = await this.users
      .find({ localDeals: true, postcode: { $exists: true }, $or: [{ localDealsPoint: { $exists: false } }, { localDealsArea: { $exists: false } }] })
      .select('postcode localDealsPoint')
      .limit(limit)
      .lean();
    let found = 0;
    for (const user of waiting) {
      const point = user.localDealsPoint ?? (await localDealsPoint(user.postcode!));
      if (!point) continue;
      await this.users.updateOne({ _id: user._id, localDeals: true, postcode: user.postcode }, { $set: { localDealsPoint: point, localDealsArea: postcodeDistrict(user.postcode) ?? '' } });
      found++;
    }
    if (found) this.logger.log(`Placed ${found} customer(s) for local deals`);
    return found;
  }
}
