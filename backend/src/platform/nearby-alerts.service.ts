import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { DateTime } from 'luxon';
import { Model, Types } from 'mongoose';
import { BusinessStatus } from '../common/enums';
import { offerSlug } from '../common/public-offer';
import { DEFAULT_SEARCH_RADIUS_MILES, METRES_PER_MILE } from '../common/search-radius';
import { AppDevice, AppDeviceDocument, CUSTOMER_APP } from '../schemas/app-device.schema';
import { Business, BusinessDocument } from '../schemas/business.schema';
import { FcmService } from './fcm.service';

const LONDON = 'Europe/London';

/** A phone gets at most this many "new offer near you" alerts a day (UK day). */
export const NEARBY_DAILY_LIMIT = 3;
/** The widest "near you" a phone can choose. */
export const NEARBY_MAX_RADIUS_MILES = 15;
/** No nearby alerts from 22:00 to 09:00 UK time: they are skipped, not saved for the morning. */
export const QUIET_FROM_HOUR = 22;
export const QUIET_UNTIL_HOUR = 9;

export function isQuietHours(now: Date): boolean {
  const hour = DateTime.fromJSDate(now, { zone: LONDON }).hour;
  return hour >= QUIET_FROM_HOUR || hour < QUIET_UNTIL_HOUR;
}

export function ukDay(now: Date): string {
  return DateTime.fromJSDate(now, { zone: LONDON }).toISODate()!;
}

/** "0.4 miles away", "1 mile away", "3.2 miles away". */
export function milesAway(metres: number): string {
  const miles = Math.max(0.1, Math.round((metres / METRES_PER_MILE) * 10) / 10);
  return miles === 1 ? '1 mile away' : `${miles} miles away`;
}

export interface AnnouncedOffer {
  _id: Types.ObjectId;
  title: string;
  businessId: Types.ObjectId;
  displayLabel?: string;
  startsAt?: Date | null;
  endsAt?: Date | null;
}

/**
 * "New offer near you" for app users, with or without an account. When an offer goes live for the first time, phones
 * whose chosen area is within both their own distance of the takeaway and the takeaway's search radius (so nobody is
 * told about one their searches don't show), and whose cuisines (if they picked any) include the takeaway's, get one
 * notification, within the daily limit and outside quiet hours. Phones that already heard about the offer as followers
 * are skipped.
 */
@Injectable()
export class NearbyAlertsService {
  private readonly logger = new Logger(NearbyAlertsService.name);

  constructor(
    @InjectModel(AppDevice.name) private readonly devices: Model<AppDeviceDocument>,
    @InjectModel(Business.name) private readonly businesses: Model<BusinessDocument>,
    private readonly fcm: FcmService,
  ) {}

  /** Never throws. Returns the number of phones notified. */
  async announce(offer: AnnouncedOffer, options: { skipInstallationIds?: Set<string>; now?: Date } = {}): Promise<number> {
    if (!this.fcm.enabled) return 0;
    const now = options.now ?? new Date();
    try {
      if (isQuietHours(now)) return 0;
      if ((offer.startsAt && offer.startsAt > now) || (offer.endsAt && offer.endsAt < now)) return 0;
      const business = await this.businesses.findById(offer.businessId).select('name slug status location categories searchRadiusMiles').lean();
      const point = business?.location?.coordinates;
      if (!business || business.status !== BusinessStatus.ACTIVE || point?.length !== 2) return 0;

      const recipients = await this.recipients(point as [number, number], business.categories ?? [], business.searchRadiusMiles ?? DEFAULT_SEARCH_RADIUS_MILES, options.skipInstallationIds);
      const day = ukDay(now);
      const allowed: typeof recipients = [];
      for (const device of recipients) {
        if (await this.claimDailySlot(device._id, day)) allowed.push(device);
      }
      if (allowed.length === 0) return 0;

      const distance = new Map(allowed.map((d) => [d.installationId, d.distanceMeters]));
      const url = `/offer/${String(offer._id)}-${offerSlug(offer.title, business.name)}`;
      const headline = offer.displayLabel?.trim() ? `${offer.displayLabel.trim()} at ${business.name}` : `New offer at ${business.name}`;
      const sent = await this.fcm.send(
        allowed.map((d) => d.installationId),
        (id) => ({
          title: headline,
          body: `${offer.title} · ${milesAway(distance.get(id) ?? 0)}`,
          channel: 'nearby_offers',
          tag: `offer-${String(offer._id)}`,
          data: { type: 'offer', offerId: String(offer._id), businessSlug: business.slug, url },
        }),
      );
      // A phone whose send failed gets its slot back
      const delivered = new Set(sent);
      const failed = allowed.filter((d) => !delivered.has(d.installationId)).map((d) => d._id);
      if (failed.length) await this.devices.updateMany({ _id: { $in: failed }, nearbyDay: day, nearbyCount: { $gt: 0 } }, { $inc: { nearbyCount: -1 } });
      return sent.length;
    } catch (err) {
      this.logger.warn(`Nearby alerts for offer ${String(offer._id)} failed: ${(err as Error).message}`);
      return 0;
    }
  }

  /**
   * Phones with nearby alerts on, no further from the takeaway than its search radius, whose own distance reaches it
   * and whose cuisines match it.
   */
  async recipients(point: [number, number], categories: Types.ObjectId[], searchRadiusMiles: number, skip?: Set<string>) {
    const cuisineMatch = categories.length ? { $or: [{ categoryIds: { $size: 0 } }, { categoryIds: { $in: categories } }] } : { categoryIds: { $size: 0 } };
    const found = await this.devices.aggregate<{ _id: Types.ObjectId; installationId: string; distanceMeters: number }>([
      {
        $geoNear: {
          near: { type: 'Point', coordinates: point },
          distanceField: 'distanceMeters',
          maxDistance: Math.min(NEARBY_MAX_RADIUS_MILES, searchRadiusMiles) * METRES_PER_MILE,
          spherical: true,
          query: { nearbyAlerts: true, ...CUSTOMER_APP, ...cuisineMatch },
        },
      },
      { $match: { $expr: { $lte: ['$distanceMeters', { $multiply: ['$radiusMiles', METRES_PER_MILE] }] } } },
      { $limit: 20_000 },
      { $project: { installationId: 1, distanceMeters: 1 } },
    ]);
    return skip?.size ? found.filter((d) => !skip.has(d.installationId)) : found;
  }

  /**
   * Takes one of today's nearby alerts for the phone, or returns false when it has had its share. Conditional updates
   * only, so two offers announced at once can't both take the last slot.
   */
  async claimDailySlot(deviceId: Types.ObjectId, day: string): Promise<boolean> {
    const sameDay = () => this.devices.updateOne({ _id: deviceId, nearbyDay: day, nearbyCount: { $lt: NEARBY_DAILY_LIMIT } }, { $inc: { nearbyCount: 1 } });
    if ((await sameDay()).modifiedCount) return true;
    const newDay = await this.devices.updateOne({ _id: deviceId, nearbyDay: { $ne: day } }, { $set: { nearbyDay: day, nearbyCount: 1 } });
    if (newDay.modifiedCount) return true;
    // Another announcement started the day first: try today's count once more
    return (await sameDay()).modifiedCount > 0;
  }
}
