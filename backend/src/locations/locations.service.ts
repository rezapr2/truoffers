import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Model } from 'mongoose';
import { BusinessStatus } from '../common/enums';
import { BULK_POSTCODES, geocodePostcode, locatePostcodes } from '../common/postcode.util';
import { Business, BusinessDocument } from '../schemas/business.schema';

// A postcode postcodes.io doesn't know (mistyped, or too new) is tried again after a day
const RETRY_AFTER_MS = 24 * 3600_000;

/**
 * Finds the map position of takeaways that don't have their postcode's own: listings from before accuracy was
 * kept, and ones saved while postcodes.io was down.
 */
@Injectable()
export class LocationsService {
  private readonly logger = new Logger(LocationsService.name);

  constructor(@InjectModel(Business.name) private readonly businesses: Model<BusinessDocument>) {}

  @Cron(CronExpression.EVERY_10_MINUTES)
  async scheduled() {
    if (process.env.NODE_ENV === 'test') return;
    try {
      const { checked, located } = await this.locateDue();
      if (checked) this.logger.log(`Located ${located} of ${checked} takeaway(s)`);
    } catch (err) {
      // Nothing was marked as checked, so the next run tries the same ones
      this.logger.warn(`Locating takeaways failed: ${(err as Error).message}`);
    }
  }

  /** One request's worth of takeaways, those waiting longest first. */
  async locateDue(now = new Date()) {
    const due = await this.businesses
      .find({
        status: BusinessStatus.ACTIVE,
        locationAccuracy: { $ne: 'postcode' },
        $or: [{ locationCheckedAt: null }, { locationCheckedAt: { $lt: new Date(now.getTime() - RETRY_AFTER_MS) } }],
      })
      .select('postcode location')
      .sort({ locationCheckedAt: 1 })
      .limit(BULK_POSTCODES)
      .lean();
    if (!due.length) return { checked: 0, located: 0 };
    const points = await locatePostcodes(due.map((b) => b.postcode));
    let located = 0;
    for (const { _id, postcode, location } of due) {
      const point = points.get(postcode);
      // No such postcode, and nothing to go on: the district's centre, so nearby searches still find it
      const rough = point || location ? null : await geocodePostcode(postcode);
      const found = point ? { coordinates: point, accuracy: 'postcode' } : rough ? { coordinates: [rough.lng, rough.lat], accuracy: rough.accuracy } : null;
      // Straight to the database: Mongoose would tidy the postcode in the filter and miss one stored untidily, and
      // count this as an edit of the listing. Nothing is written if the postcode was edited meanwhile.
      const { matchedCount } = await this.businesses.collection.updateOne(
        { _id, postcode },
        {
          $set: {
            locationCheckedAt: now,
            ...(found ? { location: { type: 'Point', coordinates: found.coordinates }, locationAccuracy: found.accuracy } : {}),
          },
        },
      );
      if (point && matchedCount) located++;
    }
    return { checked: due.length, located };
  }
}
