/**
 * Google ratings backfill: syncs the active listings that have no Google rating yet. The nightly sync takes only
 * 50 listings a night, so after a big import it can take days to reach them all. Safe to run again: each run
 * takes whichever listings still have no rating.
 *
 *   npm run backfill:reviews                                   (local, ts-node)
 *   docker compose exec api npm run backfill:reviews:prod      (production image)
 *
 * Options (after `--`, e.g. `npm run backfill:reviews -- --dry-run`):
 *   --dry-run    list the listings it would sync, without asking Google
 *   --limit=N    sync at most N listings, those synced longest ago first
 *   --all        every active listing, not only those without a rating
 *
 * Each listing takes one or two Places API requests (finding the place once, then its details). They are spaced
 * out to stay well inside the API's per-minute quota.
 */
import 'reflect-metadata';
import mongoose, { Model } from 'mongoose';
import { BusinessStatus } from '../common/enums';
import { PlacesRequestError, ReviewsService } from '../reviews/reviews.module';
import { Business, BusinessDocument, BusinessSchema } from '../schemas/business.schema';
import { loadDotEnv } from '../seed/mvp-defaults';

loadDotEnv();
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/truoffers';
// At most two requests a listing, so at most about 400 a minute: Google's default quota is 600 a minute
const PAUSE_MS = 300;
const KEY_HELP = [
  'Google refuses every request with this key, so the rest were not tried. In Google Cloud, for the project that owns the key:',
  '  - APIs & Services: "Places API (New)" is enabled (the older "Places API" is a different one)',
  '  - Billing: the project has an active billing account',
  '  - Credentials, the key: its API restrictions allow "Places API (New)", and it has no website (referrer) restriction',
].join('\n');
const QUOTA_HELP = 'The Places API quota is used up for now. Run again later, or a smaller batch with --limit.';

function option(name: string): string | true | undefined {
  const arg = process.argv.slice(2).find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!arg) return undefined;
  const eq = arg.indexOf('=');
  return eq === -1 ? true : arg.slice(eq + 1);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const dryRun = option('dry-run') === true;
  const all = option('all') === true;
  const limitArg = option('limit');
  const limit = typeof limitArg === 'string' ? Number(limitArg) : undefined;
  if (limitArg !== undefined && !(Number.isInteger(limit) && limit! > 0)) {
    throw new Error('--limit needs a whole number above 0, e.g. --limit=200');
  }

  await mongoose.connect(MONGODB_URI);
  const businesses = (mongoose.models[Business.name] ?? mongoose.model(Business.name, BusinessSchema)) as Model<BusinessDocument>;
  const reviews = new ReviewsService(businesses);
  if (!reviews.enabled && !dryRun) {
    throw new Error('GOOGLE_PLACES_API_KEY is not set, so there is nothing to sync from. Set it in backend/.env or the environment.');
  }

  // A rating of 0 covers listings never synced, those Google couldn't find, and places with no reviews yet
  const filter = { status: BusinessStatus.ACTIVE, ...(all ? {} : { 'reviews.rating': { $in: [0, null] } }) };
  // Ids first: syncing changes reviews.lastSync, which a cursor sorted on it would then meet again
  let query = businesses.find(filter).select('_id name postcode').sort({ 'reviews.lastSync': 1, _id: 1 }).lean();
  if (limit) query = query.limit(limit);
  const targets = await query;
  console.log(`${targets.length} listing(s) to sync${all ? ' (all active listings)' : ' (no Google rating yet)'}.`);

  if (dryRun) {
    for (const t of targets) console.log(`  ${t.name} (${t.postcode})`);
    console.log('Dry run: nothing was synced.');
    await mongoose.disconnect();
    return;
  }

  const tally = { rated: 0, noRating: 0, notFound: 0, failed: 0 };
  for (const [i, target] of targets.entries()) {
    const business = await businesses.findById(target._id);
    if (!business) continue;
    try {
      const synced = await reviews.sync(business);
      if (!synced.googlePlaceId) tally.notFound++;
      else if (synced.reviews.rating > 0) tally.rated++;
      else tally.noRating++;
    } catch (err) {
      if (err instanceof PlacesRequestError && err.refusesAll) {
        console.error(`Stopped at ${target.name} (${target.postcode}). ${err.message}`);
        console.error(err.status === 429 ? QUOTA_HELP : KEY_HELP);
        process.exitCode = 1;
        break;
      }
      tally.failed++;
      console.warn(`  failed: ${target.name} (${target.postcode}): ${(err as Error).message}`);
    }
    if ((i + 1) % 25 === 0) console.log(`  ${i + 1}/${targets.length}`);
    if (i < targets.length - 1) await sleep(PAUSE_MS);
  }

  console.log(
    `${process.exitCode ? 'Stopped early' : 'Done'}. Rated: ${tally.rated}. On Google without a rating: ${tally.noRating}. ` +
      `Not found on Google: ${tally.notFound}. Errors: ${tally.failed}.`,
  );
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
