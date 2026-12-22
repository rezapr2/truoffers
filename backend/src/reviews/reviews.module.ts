import {
  BadGatewayException,
  Controller,
  ForbiddenException,
  Injectable,
  Logger,
  Module,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectModel, MongooseModule } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Business, BusinessDocument, BusinessSchema } from '../schemas/business.schema';
import { CurrentUser } from '../common/decorators';
import { Role } from '../common/enums';
import { hasBusinessAccess } from '../common/business-access';
import { dropCollectedHours, HOURS_STALE_AFTER_MS, storeCollectedHours } from '../opening-hours/collected-hours';
import { GooglePlace, hoursFromGoogle, isSameTakeaway } from '../opening-hours/google-hours';

const PLACES_BASE = 'https://places.googleapis.com/v1';
// Opening hours are billed at the same rate as the rating, so one request fetches both
const PLACE_FIELDS = 'rating,userRatingCount,displayName,formattedAddress,businessStatus,regularOpeningHours';

/** Google refused a Places request. The message carries Google's own reason, e.g. 403 PERMISSION_DENIED (ACCESS_DENIED). */
export class PlacesRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'PlacesRequestError';
  }

  /** Every request would be refused the same way: the key or its Google Cloud project (401, 403), or the quota (429). */
  get refusesAll() {
    return this.status === 401 || this.status === 403 || this.status === 429;
  }
}

async function placesError(res: Response, what: string): Promise<PlacesRequestError> {
  type GoogleError = { error?: { status?: string; message?: string; details?: { reason?: string }[] } };
  const { error } = ((await res.json().catch(() => undefined)) ?? {}) as GoogleError;
  const reason = error?.details?.find((d) => d.reason)?.reason;
  const why = [error?.status, reason && `(${reason})`].filter(Boolean).join(' ');
  return new PlacesRequestError(res.status, `${what}: ${res.status}${why ? ` ${why}` : ''}${error?.message ? `: ${error.message}` : ''}`);
}

// Google sync: pulls rating + review count from the Places API into the business's
// reviews cache, and its opening hours when its website doesn't give them. Key-gated —
// without GOOGLE_PLACES_API_KEY the sync is disabled (dev mode keeps the seeded ratings).
@Injectable()
export class ReviewsService {
  private readonly logger = new Logger(ReviewsService.name);

  constructor(
    @InjectModel(Business.name) private businessModel: Model<BusinessDocument>,
  ) {}

  private get apiKey() {
    return process.env.GOOGLE_PLACES_API_KEY || '';
  }

  get enabled() {
    return this.apiKey.length > 0;
  }

  async syncBusiness(businessId: string, user: { userId: string; role: Role }) {
    const business = await this.businessModel.findById(businessId);
    if (!business) throw new NotFoundException('Business not found');
    if (!hasBusinessAccess(business, user, 'staff')) {
      throw new ForbiddenException('You do not manage this business');
    }
    if (!this.enabled) {
      return {
        mode: 'disabled',
        message: 'Google review sync is not configured (set GOOGLE_PLACES_API_KEY).',
        reviews: business.reviews,
      };
    }
    const updated = await this.sync(business).catch((err) => {
      throw err instanceof PlacesRequestError ? new BadGatewayException(`Google refused the request. ${err.message}`) : err;
    });
    return { mode: 'google', reviews: updated.reviews };
  }

  /**
   * A new listing's rating, fetched without holding up whoever created it: creating a listing never waits on
   * Google, and a failed lookup only leaves it for the nightly sync.
   */
  syncInBackground(businessId: Types.ObjectId | string): void {
    if (!this.enabled) return;
    this.businessModel
      .findById(businessId)
      .then((business) => (business ? this.sync(business) : undefined))
      .catch((err) => this.logger.warn(`Review sync failed for new business ${businessId}: ${(err as Error).message}`));
  }

  /**
   * Sync one business: resolve its place ID if needed, then refresh the cache. Used by the backfill script.
   * A request Google refuses throws a PlacesRequestError and leaves the business unsynced, so it is tried again.
   */
  async sync(business: BusinessDocument) {
    if (!business.googlePlaceId) {
      const placeId = await this.findPlaceId(business);
      if (!placeId) {
        this.logger.warn(`No Google place found for "${business.name}" (${business.postcode})`);
        business.reviews.lastSync = new Date();
        await business.save();
        return business;
      }
      business.googlePlaceId = placeId;
    }

    const res = await fetch(
      `${PLACES_BASE}/places/${business.googlePlaceId}?fields=${PLACE_FIELDS}`,
      { headers: { 'X-Goog-Api-Key': this.apiKey } },
    );
    if (!res.ok) throw await placesError(res, 'Places details failed');
    const data = (await res.json()) as GooglePlace & { rating?: number; userRatingCount?: number };
    business.reviews = {
      provider: 'google',
      rating: data.rating ?? business.reviews.rating,
      count: data.userRatingCount ?? business.reviews.count,
      lastSync: new Date(),
    };
    await business.save();
    const hours = isSameTakeaway(data, business) ? hoursFromGoogle(data) : null;
    if (hours) await storeCollectedHours(this.businessModel, business._id, 'google', hours);
    else await dropCollectedHours(this.businessModel, 'google', { _id: business._id });
    return business;
  }

  private async findPlaceId(business: BusinessDocument): Promise<string | null> {
    const res = await fetch(`${PLACES_BASE}/places:searchText`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': this.apiKey,
        'X-Goog-FieldMask': 'places.id',
      },
      body: JSON.stringify({
        textQuery: `${business.name} ${business.postcode}`,
        regionCode: 'GB',
      }),
    });
    // A refused search is not "no such place": that would mark the business synced and skip it for a day
    if (!res.ok) throw await placesError(res, 'Places text search failed');
    const data = (await res.json()) as { places?: { id: string }[] };
    return data.places?.[0]?.id || null;
  }

  // Nightly refresh: sync the stalest businesses in modest batches to respect
  // Places API quotas.
  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async nightlySync() {
    // Google's details may be kept for 30 days without asking again
    await dropCollectedHours(this.businessModel, 'google', { openingHoursCheckedAt: { $lt: new Date(Date.now() - HOURS_STALE_AFTER_MS) } });
    if (!this.enabled) return;
    const cutoff = new Date(Date.now() - 24 * 3600 * 1000);
    const stale = await this.businessModel
      .find({
        status: 'active',
        $or: [{ 'reviews.lastSync': null }, { 'reviews.lastSync': { $lte: cutoff } }],
      })
      .sort({ 'reviews.lastSync': 1 })
      .limit(50);
    let synced = 0;
    for (const business of stale) {
      try {
        await this.sync(business);
        synced++;
      } catch (err) {
        this.logger.warn(`Review sync failed for ${business.slug}: ${(err as Error).message}`);
        if (err instanceof PlacesRequestError && err.refusesAll) {
          this.logger.warn('Review sync stopped: Google would refuse the rest the same way');
          break;
        }
      }
    }
    if (synced > 0) this.logger.log(`Synced Google reviews for ${synced} business(es)`);
  }
}

@Controller()
export class ReviewsController {
  constructor(private readonly service: ReviewsService) {}

  @Post('businesses/:id/sync-reviews')
  sync(@Param('id') id: string, @CurrentUser() user: { userId: string; role: Role }) {
    return this.service.syncBusiness(id, user);
  }
}

@Module({
  imports: [MongooseModule.forFeature([{ name: Business.name, schema: BusinessSchema }])],
  controllers: [ReviewsController],
  providers: [ReviewsService],
  // BusinessesService syncs each listing it creates
  exports: [ReviewsService],
})
export class ReviewsModule {}
