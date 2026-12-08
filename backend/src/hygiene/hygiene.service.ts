import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Cron, CronExpression } from '@nestjs/schedule';
import { FilterQuery, Model } from 'mongoose';
import { canonicalUkPostcode } from '../common/business-identity';
import { BusinessStatus } from '../common/enums';
import { Business, BusinessDocument, HygieneScheme } from '../schemas/business.schema';
import { FhrsEstablishment, FhrsService } from './fhrs.service';
import { pickEstablishment, stillMatches } from './hygiene-match';

const NEW_BATCH = 50;
const NIGHTLY_BATCH = 2000;
const STALE_AFTER_MS = 20 * 3600_000;
// Between two takeaways, so the agency's free API isn't hammered
const PAUSE_MS = 200;
// This many failures in a row means the API is down: stop, and try again on the next run
const MAX_FAILURES = 3;

type Checked = Pick<BusinessDocument, '_id' | 'name' | 'postcode' | 'address' | 'fhrsId'>;

/** "fhrs_5_cy-gb" is Wales (bilingual badge), "fhis_pass_en-gb" is Scotland, the rest England and Northern Ireland. */
export function hygieneScheme(ratingKey?: string): HygieneScheme {
  if (ratingKey?.startsWith('fhis')) return 'fhis';
  return ratingKey?.endsWith('cy-gb') ? 'fhrs_wales' : 'fhrs';
}

/** The register says 1900 or 1901 when there has been no inspection. Dates have no time zone: read them as UTC. */
export function inspectionDate(raw?: string): Date | undefined {
  const day = /^(\d{4})-\d{2}-\d{2}/.exec(raw ?? '');
  return day && Number(day[1]) > 1901 ? new Date(`${day[0]}T00:00:00Z`) : undefined;
}

/** Keeps each takeaway's food hygiene rating in step with the Food Standards Agency's register. */
@Injectable()
export class HygieneService {
  private readonly logger = new Logger(HygieneService.name);
  private running = false;

  constructor(
    @InjectModel(Business.name) private readonly businesses: Model<BusinessDocument>,
    private readonly fhrs: FhrsService,
  ) {}

  /** New listings, and ones whose name, postcode or register entry changed (see business.schema.ts). */
  @Cron(CronExpression.EVERY_10_MINUTES)
  async checkNew() {
    if (process.env.NODE_ENV === 'test') return;
    await this.run({ fhrsCheckedAt: null }, NEW_BATCH);
  }

  /** The agency asks for bulk use between 1am and 6am. */
  @Cron('30 2 * * *', { timeZone: 'Europe/London' })
  async refreshAll() {
    if (process.env.NODE_ENV === 'test') return;
    await this.run({ $or: [{ fhrsCheckedAt: null }, { fhrsCheckedAt: { $lt: new Date(Date.now() - STALE_AFTER_MS) } }] }, NIGHTLY_BATCH);
  }

  async run(due: FilterQuery<BusinessDocument>, limit: number) {
    if (this.running) return { checked: 0, matched: 0 };
    this.running = true;
    let checked = 0;
    let matched = 0;
    let failures = 0;
    try {
      const batch = await this.businesses
        .find({ ...due, status: BusinessStatus.ACTIVE })
        .select('name postcode address fhrsId')
        .sort({ fhrsCheckedAt: 1 })
        .limit(limit)
        .lean();
      for (const business of batch) {
        try {
          if (await this.check(business)) matched++;
          checked++;
          failures = 0;
        } catch (err) {
          // The last known rating stays
          this.logger.warn(`Hygiene check failed for "${business.name}": ${(err as Error).message}`);
          if (++failures >= MAX_FAILURES) break;
        }
        await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
      }
    } finally {
      this.running = false;
    }
    if (checked) this.logger.log(`Checked ${checked} hygiene rating(s), ${matched} on the register`);
    return { checked, matched };
  }

  /** Matches one takeaway and stores what the register says. Returns whether it is on the register. */
  async check(business: Checked): Promise<boolean> {
    const found = await this.find(business);
    const ratingDate = inspectionDate(found?.ratingDate);
    const fields: Record<string, unknown> = {
      fhrsId: found?.fhrsId,
      // Scotland writes "Awaiting Inspection", the rest of the UK "AwaitingInspection"
      fhrsRating: found?.rating?.replace(/\s+/g, '') || undefined,
      fhrsRatingDate: ratingDate,
      fhrsScheme: found ? hygieneScheme(found.ratingKey) : undefined,
      fhrsCheckedAt: new Date(),
    };
    const set = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
    const unset = Object.fromEntries(Object.keys(fields).filter((field) => fields[field] === undefined).map((field) => [field, 1]));
    await this.businesses.updateOne(
      // Nothing is written if the listing was edited or verified meanwhile; it is checked again on the next run
      { _id: business._id, name: business.name, postcode: business.postcode, fhrsId: business.fhrsId ?? null },
      { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) },
      // A routine check is not an edit of the listing
      { timestamps: false },
    );
    return !!found;
  }

  private async find(business: Checked): Promise<FhrsEstablishment | null> {
    if (business.fhrsId) {
      const known = await this.fhrs.byId(business.fhrsId);
      if (known && stillMatches(business, known)) return known;
    }
    const postcode = canonicalUkPostcode(business.postcode);
    return postcode ? pickEstablishment(business, await this.fhrs.atPostcode(postcode)) : null;
  }
}
