import { FilterQuery, Model, Types } from 'mongoose';
import { BusinessDocument } from '../schemas/business.schema';
import { DAYS, weekOf, WeekHours } from './opening-hours';

export type CollectedFrom = 'website' | 'google';

// Google allows its details to be kept for 30 days; website hours nobody has seen for that long may be out of date
export const HOURS_STALE_AFTER_MS = 30 * 24 * 3600_000;

const NO_HOURS: FilterQuery<BusinessDocument> = { $and: DAYS.map((day) => ({ [`openingHours.${day}`]: { $in: [null, ''] } })) };

/**
 * Whose hours may be replaced: the website's beat Google's, and hours a person typed (or that have no source, from
 * before sources were kept) or a connected Foodbell site sends are never touched.
 */
function replaceable(from: CollectedFrom, now: Date): FilterQuery<BusinessDocument> {
  return {
    $or: [
      NO_HOURS,
      { openingHoursSource: 'google' },
      { openingHoursSource: 'foodbell', 'foodbell.status': { $ne: 'connected' } },
      from === 'website'
        ? { openingHoursSource: 'website' }
        : { openingHoursSource: 'website', openingHoursCheckedAt: { $lt: new Date(now.getTime() - HOURS_STALE_AFTER_MS) } },
    ],
  };
}

/** Stores hours found on the takeaway's website or Google listing, unless better ones are there already. */
export async function storeCollectedHours(businesses: Model<BusinessDocument>, id: Types.ObjectId, from: CollectedFrom, found: WeekHours): Promise<boolean> {
  const openingHours = weekOf(found);
  if (!Object.keys(openingHours).length) return false;
  const now = new Date();
  const { modifiedCount } = await businesses.updateOne(
    { _id: id, ...replaceable(from, now) },
    { $set: { openingHours, openingHoursSource: from, openingHoursCheckedAt: now } },
    // A routine check is not an edit of the listing
    { timestamps: false },
  );
  return modifiedCount > 0;
}

/** Takes away collected hours that may no longer be kept or shown. */
export async function dropCollectedHours(businesses: Model<BusinessDocument>, from: CollectedFrom, which: FilterQuery<BusinessDocument>): Promise<number> {
  const { modifiedCount } = await businesses.updateMany(
    { ...which, openingHoursSource: from },
    { $unset: { openingHours: 1, openingHoursSource: 1, openingHoursCheckedAt: 1 } },
    { timestamps: false },
  );
  return modifiedCount;
}
