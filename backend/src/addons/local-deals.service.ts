import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import { unsubscribeLink } from '../campaigns/campaigns.service';
import { BusinessStatus, PUBLIC_OFFER_STATUSES } from '../common/enums';
import { LOCAL_DEALS_PER_WEEK, localDealsPoint } from '../common/local-deals';
import { lastUsable, stillOn } from '../common/offer-end';
import { offerSlug } from '../common/public-offer';
import { DEFAULT_SEARCH_RADIUS_MILES, METRES_PER_MILE } from '../common/search-radius';
import { EmailService, siteUrl } from '../platform/email.service';
import { isQuietHours } from '../platform/nearby-alerts.service';
import { PushService } from '../platform/push.service';
import { londonWeekday } from '../scraper/extraction/london-time';
import { AddonOrder, AddonOrderDocument, AddonOrderStatus } from '../schemas/addon.schema';
import { Business, BusinessDocument } from '../schemas/business.schema';
import { Offer, OfferDocument } from '../schemas/offer.schema';
import { User, UserDocument, UserStatus } from '../schemas/user.schema';

const DAY = 24 * 3600_000;
const EARTH_METRES = 6_378_100;
const BATCH = 100;
const LOCK_MS = 5 * 60_000;
/** An alert that couldn't start by this long after its time is refunded instead: "tonight" is no use tomorrow. */
export const LATEST_START_MS = 3 * 3600_000;

type DealOffer = Pick<Offer, 'title' | 'displayLabel' | 'status' | 'startsAt' | 'endsAt' | 'eligibleWeekdays' | 'dailyStartTime' | 'dailyEndTime' | 'maxRedemptions' | 'redemptionCount'>;
type Audience = Pick<Business, 'members' | 'ownerId' | 'location' | 'searchRadiusMiles'>;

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
 * takeaway's search radius, at most LOCAL_DEALS_PER_WEEK in any 7 days from all takeaways together. It goes to their
 * phone or browser when they have push on, otherwise by email, says it was paid for, and has its own unsubscribe link.
 */
@Injectable()
export class LocalDealsService {
  private readonly logger = new Logger(LocalDealsService.name);

  constructor(
    @InjectModel(AddonOrder.name) private readonly orders: Model<AddonOrderDocument>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(Business.name) private readonly businesses: Model<BusinessDocument>,
    @InjectModel(Offer.name) private readonly offers: Model<OfferDocument>,
    private readonly push: PushService,
    private readonly email: EmailService,
  ) {}

  radiusMiles(business: Pick<Business, 'searchRadiusMiles'>): number {
    return business.searchRadiusMiles ?? DEFAULT_SEARCH_RADIUS_MILES;
  }

  /** Not sent twice in a week already, counted back from `at`. */
  private underLimit(at: Date): FilterQuery<UserDocument> {
    const earlier = `localDealsSentAt.${LOCAL_DEALS_PER_WEEK - 1}`;
    return { $or: [{ [earlier]: { $exists: false } }, { [earlier]: { $lte: new Date(at.getTime() - 7 * DAY) } }] };
  }

  /** The people an alert sent at `at` could reach, or null when the takeaway has no position. */
  private audience(business: Audience, at: Date): FilterQuery<UserDocument> | null {
    const point = business.location?.coordinates;
    if (point?.length !== 2) return null;
    const team = [...(business.members ?? []).map((m) => m.userId), business.ownerId].filter((id): id is Types.ObjectId => !!id);
    return {
      _id: { $nin: team },
      localDeals: true,
      status: UserStatus.ACTIVE,
      // Someone could have typed another person's address
      emailVerifiedAt: { $exists: true },
      localDealsPoint: { $geoWithin: { $centerSphere: [point, (this.radiusMiles(business) * METRES_PER_MILE) / EARTH_METRES] } },
      ...this.underLimit(at),
    };
  }

  async reach(business: Audience, at: Date): Promise<number> {
    const filter = this.audience(business, at);
    return filter ? this.users.countDocuments(filter) : 0;
  }

  /**
   * Sends a due alert, or carries on with one that was interrupted. Null when it isn't due or something else is sending
   * it. `now` is the time to act as if it is, for tests.
   */
  async process(id: Types.ObjectId | string, minReach: number, now = new Date()): Promise<AlertOutcome> {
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
    const people = business && this.audience(business, now);

    if (!order.startedAt) {
      const notSent = (problem: string) => ({ reached: 0, problem });
      if (now.getTime() - order.sendAt!.getTime() > LATEST_START_MS || isQuietHours(now)) return notSent('We couldn’t send it at the time you picked');
      if (!business || business.status !== BusinessStatus.ACTIVE || business.frozen) return notSent('Your listing isn’t live');
      const problem = offerProblem(offer, now);
      if (problem) return notSent(problem);
      const audience = people ? await this.users.countDocuments(people) : 0;
      if (audience < Math.max(1, minReach)) return notSent('Too few people nearby could get it');
      await this.orders.updateOne({ _id: order._id }, { $set: { startedAt: now, audience } });
    }

    let { cursor } = order;
    // An interrupted alert stops where it is once the deal has gone or it is too late in the evening
    while (business && offer && people && !isQuietHours(clock()) && !offerProblem(offer, clock())) {
      const batch = await this.users
        .find(cursor ? { ...people, _id: { ...people._id, $gt: cursor } } : people)
        .sort({ _id: 1 })
        .limit(BATCH)
        .select('email')
        .lean();
      if (!batch.length) break;
      const sent = { push: 0, email: 0 };
      for (const user of batch) {
        if (!(await this.claim(user._id, order._id, clock()))) continue;
        const channel = await this.deliver(user, order, business, offer);
        if (channel) sent[channel]++;
        else await this.users.updateOne({ _id: user._id, lastLocalDeal: order._id }, { $pop: { localDealsSentAt: -1 } });
      }
      cursor = batch[batch.length - 1]._id;
      await this.orders.updateOne({ _id: order._id }, { $inc: { sentPush: sent.push, sentEmail: sent.email }, $set: { cursor, lockedUntil: new Date(clock().getTime() + LOCK_MS) } });
    }
    const done = await this.orders.findById(order._id).select('sentPush sentEmail').lean();
    return { reached: (done?.sentPush ?? 0) + (done?.sentEmail ?? 0) };
  }

  /**
   * Takes one of the person's weekly deals, or returns false when they've had their share, had this one already or
   * turned local deals off meanwhile. One conditional update, so two alerts at once can't both take the last.
   */
  async claim(userId: Types.ObjectId, orderId: Types.ObjectId, at: Date): Promise<boolean> {
    const taken = await this.users.updateOne(
      { _id: userId, localDeals: true, status: UserStatus.ACTIVE, lastLocalDeal: { $ne: orderId }, ...this.underLimit(at) },
      // One more than the limit is kept, so a failed send can be handed back
      { $push: { localDealsSentAt: { $each: [at], $position: 0, $slice: LOCAL_DEALS_PER_WEEK + 1 } }, $set: { lastLocalDeal: orderId } },
      { timestamps: false },
    );
    return taken.modifiedCount > 0;
  }

  /** To their devices when they have push on, otherwise by email. Null when neither worked. */
  private async deliver(user: { _id: Types.ObjectId; email: string }, order: AddonOrderDocument, business: Pick<Business, 'name' | 'slug'>, offer: DealOffer & { _id: Types.ObjectId }): Promise<'push' | 'email' | null> {
    const offerId = String(offer._id);
    const url = `/offer/${offerId}-${offerSlug(offer.title, business.name)}`;
    const headline = `${offer.displayLabel?.trim() || 'A deal'} at ${business.name}`;
    const devices = await this.push.sendToUser(user._id, {
      title: headline,
      body: `${offer.title} · Promoted, near you`,
      url,
      tag: `deal-${String(order._id)}`,
      appChannel: 'nearby_offers',
      appData: { type: 'offer', offerId, businessSlug: business.slug },
    });
    if (devices) return 'push';
    const userId = String(user._id);
    const { status } = await this.email.sendDirect({
      to: user.email,
      label: `addon:${String(order._id)}`,
      subject: `${headline}, near you`,
      body: `${offer.title}\n\n${siteUrl(url)}\n\nPromoted: ${business.name} paid to send you this deal.`,
      because: `you turned on local deals. You get at most ${LOCAL_DEALS_PER_WEEK} a week`,
      unsubscribeUrl: unsubscribeLink(userId, 'deals'),
      oneClickUrl: unsubscribeLink(userId, 'deals', true),
    });
    return status === 'failed' ? null : 'email';
  }

  /** People who turned local deals on, or moved, while their postcode couldn't be looked up. */
  async locateMissing(limit = 50): Promise<number> {
    const waiting = await this.users.find({ localDeals: true, localDealsPoint: { $exists: false }, postcode: { $exists: true } }).select('postcode').limit(limit).lean();
    let found = 0;
    for (const user of waiting) {
      const point = await localDealsPoint(user.postcode!);
      if (!point) continue;
      await this.users.updateOne({ _id: user._id, localDeals: true, postcode: user.postcode }, { $set: { localDealsPoint: point } });
      found++;
    }
    if (found) this.logger.log(`Placed ${found} customer(s) for local deals`);
    return found;
  }
}
