import type { FilterQuery, Model, Types } from 'mongoose';
import type { StorageService } from '../platform/storage.service';
import type { BusinessDocument } from '../schemas/business.schema';
import type { ScrapedWebsiteDocument } from '../schemas/scraped-website.schema';

/**
 * Logos the robot takes from takeaways' websites (scraper/lifecycle/website-logos.ts) are our own copies. These
 * delete a copy once no listing shows it: the branches of one website share theirs.
 */
export async function releaseWebsiteLogo(businesses: Model<BusinessDocument>, storage: Pick<StorageService, 'keyFromUrl' | 'remove'>, url: string | undefined | null): Promise<void> {
  const key = storage.keyFromUrl(url);
  if (!key || (await businesses.exists({ logoUrl: url }))) return;
  await storage.remove(key);
}

/** Takes the logos the robot took off these listings and deletes our copies (an opt-out). Logos people uploaded stay. */
export async function dropWebsiteLogos(businesses: Model<BusinessDocument>, storage: Pick<StorageService, 'keyFromUrl' | 'remove'>, which: FilterQuery<BusinessDocument>): Promise<number> {
  const taken = await businesses.find({ ...which, logoSource: 'website' }).select('logoUrl').lean();
  if (!taken.length) return 0;
  await businesses.updateMany(
    { _id: { $in: taken.map((b) => b._id) }, logoSource: 'website' },
    { $unset: { logoUrl: 1, logoSource: 1, logoSourceUrl: 1, logoRejectedUrl: 1 } },
    // Not an edit of the listing
    { timestamps: false },
  );
  for (const url of new Set(taken.map((b) => b.logoUrl))) await releaseWebsiteLogo(businesses, storage, url);
  return taken.length;
}

/**
 * A person just matched this listing to a website. The logo is only taken while the website is checked, and that
 * check is already over, so the next one is made due now instead of tomorrow (the scheduler looks every 5 minutes).
 * A website that isn't checked any more stays so, and one that is failing, or turned our browser away, keeps its
 * backoff.
 */
export async function checkSoonForLogo(
  businesses: Model<BusinessDocument>,
  sites: Model<ScrapedWebsiteDocument>,
  siteId: Types.ObjectId,
  businessId: Types.ObjectId,
): Promise<void> {
  if (!(await businesses.exists({ _id: businessId, logoUrl: { $in: [null, ''] } }))) return;
  const now = new Date();
  await sites.updateOne({ _id: siteId, nextCheckAt: { $gt: now }, failureCount: { $in: [null, 0] }, renderBlockedAt: null }, { $set: { nextCheckAt: now } });
}
