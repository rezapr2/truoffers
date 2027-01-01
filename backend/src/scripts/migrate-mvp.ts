/**
 * MVP migration: moves an existing database to the MVP spec's model. Idempotent; each one-off step records
 * itself in the `migrations` collection and is skipped next time, so admin edits made afterwards are kept.
 *
 *   npm run migrate:mvp                                  (local, ts-node)
 *   docker compose exec api npm run migrate:mvp:prod     (production image)
 *
 * 1. Staff roles: support_admin becomes moderator, sales_admin becomes admin.
 * 2. Existing accounts count as email-verified (once); new sign-ups verify by email.
 * 3. Businesses: verificationStatus becomes verificationLevel (0-3); "Foodbell verified" becomes the separate
 *    Foodbell partner tag; the owner becomes the first team member; source and delivery/collection defaults.
 * 4. Claims filed before the MVP flow get the new fields (kind, phone check result, submission date).
 * 5. Plans get the plan editor's structure; the spec's MVP plans are set up once (Free, Standard,
 *    Professional on sale; Starter and Premium hidden).
 * 6. Promotion products, offer types, site settings, starter content and blog posts (once); missing settings
 *    get defaults.
 * 6c. Promotion descriptions say where each one shows now; the Homepage spot comes off sale (once).
 * 6d. The Homepage spot's description says where it shows now that the homepage has "Featured offers" (once).
 * 7. Wallet-funded daily promotions end (their wallet balances are reported, not touched).
 * 8. Cuisines get the taxonomy fields; the starter cuisines the database doesn't have are added (once).
 * 9. Websites waiting for a weekly import check move to the daily schedule (once).
 * 9a. Offer labels reading "2 for 1" become "Buy 1 Get 1 Free" (once).
 * 9b. Websites feeding a listing that was merged into another feed the kept listing, and imported offers link to
 *     the website they were found on, not another website of the same listing (once).
 * 9c. Offers get the fields their titles are built from (item, maximum discount, order types stated) and their
 *     original text; the live ones that don't say what is free go to the moderators' queue (once).
 * 9d. Five live records that contradicted their own words, or had a wrong or missing town, are corrected (once).
 * 9e. Four takeaways' addresses that were wrong are corrected (once).
 * 9f. The help page's question and the blog post about the badge quote it as it reads now, "✓ Verified" (once).
 * 9g. The same, for an admin's own version of the emails that say a takeaway is verified (once).
 * 10. Indexes for every new collection.
 */
import 'reflect-metadata';
import mongoose, { Model, Schema } from 'mongoose';
import { PromotionPlacement, PromotionStatus, Role, SLOT_HOLDING_PROMOTION_STATUSES } from '../common/enums';
import { DEFAULT_OFFER_TYPES } from '../content/content.service';
import { DEFAULT_PROMOTION_PRODUCTS } from '../promotions/promotions.service';
import { AdminAuditLog, AdminAuditLogSchema } from '../schemas/admin-audit-log.schema';
import { BlogPost, BlogPostSchema } from '../schemas/blog.schema';
import { Boost, BoostSchema } from '../schemas/boost.schema';
import { Campaign, CampaignSchema } from '../schemas/campaign.schema';
import { SupportTicket, SupportTicketSchema } from '../schemas/support.schema';
import { Business, BusinessSchema } from '../schemas/business.schema';
import { BusinessChangeRequest, BusinessChangeRequestSchema, BusinessInvite, BusinessInviteSchema } from '../schemas/business-team.schema';
import { Category, CategorySchema } from '../schemas/category.schema';
import { Claim, ClaimFile, ClaimFileSchema, ClaimSchema } from '../schemas/claim.schema';
import { EmailLog, EmailLogSchema, EmailTemplate, EmailTemplateSchema } from '../schemas/email.schema';
import { LoginEvent, LoginEventSchema } from '../schemas/login-event.schema';
import { Notification, NotificationSchema } from '../schemas/notification.schema';
import { Offer, OfferSchema } from '../schemas/offer.schema';
import { Coupon, CouponSchema, Payment, PaymentSchema, StripeEvent, StripeEventSchema } from '../schemas/payment.schema';
import { Plan, PlanSchema } from '../schemas/plan.schema';
import { Promotion, PromotionProduct, PromotionProductSchema, PromotionSchema } from '../schemas/promotion.schema';
import { BusinessStrike, BusinessStrikeSchema, Report, ReportBlock, ReportBlockSchema, ReportCase, ReportCaseSchema, ReportSchema } from '../schemas/report.schema';
import { SiteSettings, SiteSettingsSchema } from '../schemas/site-settings.schema';
import { Subscription, SubscriptionSchema } from '../schemas/subscription.schema';
import { Area, AreaSchema, HelpPage, HelpPageSchema, OfferTypeConfig, OfferTypeConfigSchema, SiteContent, SiteContentSchema } from '../schemas/taxonomy.schema';
import { User, UserSchema } from '../schemas/user.schema';
import { registrableDomain } from '../common/order-link';
import { offerLinkFor } from '../scraper/lifecycle/offer-mapping';
import { titleBackfillOf, unnamedCandidateFlags } from './offer-title-backfill';
import { ADDRESS_CORRECTIONS, correctBadgeWording, correctEmailWording, correctRecords, RECORD_CORRECTIONS, TOWN_CORRECTIONS } from './record-corrections';
import { comparableCuisine, cuisineSeoText, loadDotEnv, MVP_PLANS, STARTER_AREAS, STARTER_CUISINES, STARTER_BLOG_POSTS, STARTER_FAQS, STARTER_HELP_PAGES, SUPPLIER_PLANS } from '../seed/mvp-defaults';

loadDotEnv();
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/truoffers';

function model(name: string, schema: Schema<any>): Model<any> {
  return mongoose.models[name] ?? mongoose.model(name, schema);
}

const LEVEL_BY_STATUS: Record<string, number> = {
  unclaimed: 0,
  claimed: 1,
  verified: 2,
  foodbell_verified: 2,
  trusted_partner: 2,
  franchise_verified: 2,
};

async function once(db: mongoose.mongo.Db, id: string, step: () => Promise<string>) {
  const migrations = db.collection<{ _id: string; at: Date; result: string }>('migrations');
  if (await migrations.findOne({ _id: id })) {
    console.log(`  ${id}: already done`);
    return;
  }
  const result = await step();
  await migrations.insertOne({ _id: id, at: new Date(), result });
  console.log(`  ${id}: ${result}`);
}

async function main() {
  await mongoose.connect(MONGODB_URI);
  const db = mongoose.connection.db!;
  console.log('MVP migration on', MONGODB_URI.replace(/\/\/[^@]*@/, '//***@'));

  // 1. Staff roles (always safe to repeat)
  const moderators = await db.collection('users').updateMany({ role: Role.SUPPORT_ADMIN }, { $set: { role: Role.MODERATOR } });
  const admins = await db.collection('users').updateMany({ role: Role.SALES_ADMIN }, { $set: { role: Role.ADMIN } });
  console.log(`  roles: ${moderators.modifiedCount} support_admin → moderator, ${admins.modifiedCount} sales_admin → admin`);

  // 2. Existing accounts are treated as verified once; everyone who signs up from now on confirms by email.
  await once(db, 'mvp-users-email-v1', async () => {
    const result = await db.collection('users').updateMany(
      { emailVerifiedAt: { $exists: false }, status: { $ne: 'deleted' } },
      [{ $set: { emailVerifiedAt: { $ifNull: ['$createdAt', '$$NOW'] }, offerAlerts: { $ifNull: ['$offerAlerts', true] } } }],
    );
    return `${result.modifiedCount} existing account(s) marked email-verified`;
  });

  // 3. Businesses (idempotent: only rows without a verificationLevel)
  const businesses = db.collection('businesses');
  let migrated = 0;
  for await (const b of businesses.find({ verificationLevel: { $exists: false } })) {
    const status = (b.verificationStatus as string | undefined) ?? 'unclaimed';
    let level = LEVEL_BY_STATUS[status] ?? 0;
    // "Claimed" without an owner is just unclaimed.
    if (level === 1 && !b.ownerId) level = 0;
    const set: Record<string, unknown> = {
      verificationLevel: level,
      source: b.importSource ? 'import' : b.ownerId ? 'owner' : 'admin',
      delivery: b.delivery ?? true,
      collection: b.collection ?? true,
      frozen: false,
      socialLinks: b.socialLinks ?? {},
    };
    if (status === 'foodbell_verified') set.isFoodbellClient = true;
    if (level >= 2) {
      const verifiedAt = (b.updatedAt as Date | undefined) ?? new Date();
      set.verifiedAt = verifiedAt;
      set.reverificationDueAt = new Date(new Date(verifiedAt).setMonth(verifiedAt.getMonth() + 12));
    }
    if (b.ownerId && !(b.members as unknown[] | undefined)?.length) {
      set.members = [{ userId: b.ownerId, role: 'owner', addedAt: (b.updatedAt as Date | undefined) ?? new Date() }];
    }
    await businesses.updateOne({ _id: b._id }, { $set: set, $unset: { verificationStatus: 1 } });
    migrated++;
  }
  console.log(`  businesses: ${migrated} moved to verification levels and teams`);

  // 4. Claims from before the MVP flow
  await once(db, 'mvp-claims-v1', async () => {
    let count = 0;
    for await (const c of db.collection('claims').find({ kind: { $exists: false } })) {
      const set: Record<string, unknown> = {
        kind: 'existing',
        phoneOtpPassed: !!c.otpVerified,
        domainCheckPassed: false,
        fhrsMatch: false,
        messages: c.evidence ? [{ from: 'owner', body: `Evidence given with the original claim: ${c.evidence}`, createdAt: c.createdAt }] : [],
        checklist: {},
        phoneCheck: { attempts: 0, sends: 0 },
        domainCheck: { attempts: 0 },
      };
      // The driver would store undefined as null, so absent values are left out.
      if (c.status === 'pending') set.submittedAt = c.createdAt;
      if (['approved', 'rejected'].includes(c.status)) set.decidedAt = c.updatedAt;
      if (c.reviewedBy) set.reviewerId = c.reviewedBy;
      if (c.reviewNote) set.notes = c.reviewNote;
      await db.collection('claims').updateOne({ _id: c._id }, { $set: set, $unset: { otpCode: 1, otpVerified: 1, reviewedBy: 1, reviewNote: 1, riskLevel: 1 } });
      count++;
    }
    return `${count} claim(s) given the verification fields`;
  });

  // 5. Plans
  await once(db, 'mvp-plans-v1', async () => {
    const plans = db.collection('plans');
    for (const plan of [...MVP_PLANS, ...SUPPLIER_PLANS]) {
      await plans.updateOne({ key: plan.key }, { $set: { ...plan, updatedAt: new Date() }, $setOnInsert: { createdAt: new Date(), stripe: {} } }, { upsert: true });
    }
    return `${MVP_PLANS.length} takeaway and ${SUPPLIER_PLANS.length} supplier plan(s) set up (Free, Standard, Professional on sale)`;
  });

  // 6. Catalogues and settings
  await once(db, 'mvp-catalogues-v1', async () => {
    const products = db.collection('promotionproducts');
    for (const product of DEFAULT_PROMOTION_PRODUCTS) {
      await products.updateOne({ key: product.key }, { $setOnInsert: { active: true, ...product, createdAt: new Date(), updatedAt: new Date() } }, { upsert: true });
    }
    for (const type of DEFAULT_OFFER_TYPES) {
      await db.collection('offertypes').updateOne({ key: type.key }, { $setOnInsert: { ...type, createdAt: new Date(), updatedAt: new Date() } }, { upsert: true });
    }
    await db.collection('sitesettings').updateOne({ key: 'site' }, { $setOnInsert: { key: 'site', createdAt: new Date() } }, { upsert: true });
    await db.collection('sitecontents').updateOne({ key: 'faqs' }, { $setOnInsert: { key: 'faqs', value: STARTER_FAQS } }, { upsert: true });
    for (const page of STARTER_HELP_PAGES) {
      await db.collection('helppages').updateOne({ slug: page.slug }, { $setOnInsert: { ...page, createdAt: new Date(), updatedAt: new Date() } }, { upsert: true });
    }
    // Towns that already have takeaways become areas.
    const towns: string[] = (await businesses.distinct('town', { status: 'active', town: { $nin: [null, ''] } })) as string[];
    let order = 0;
    for (const town of towns) {
      const starter = STARTER_AREAS.find((a) => a.slug === town.toLowerCase());
      await db.collection('areas').updateOne(
        { slug: town.toLowerCase() },
        { $setOnInsert: { name: town, slug: town.toLowerCase(), sortOrder: order++, active: true, postcodeDistricts: starter?.postcodeDistricts ?? [], ...(starter?.seoText ? { seoText: starter.seoText } : {}), createdAt: new Date(), updatedAt: new Date() } },
        { upsert: true },
      );
    }
    return 'promotion products, offer types, settings, FAQs, help pages and areas created';
  });

  // 6a. Starter blog posts (the blog used to show placeholders)
  await once(db, 'mvp-blog-v1', async () => {
    let created = 0;
    for (const post of STARTER_BLOG_POSTS) {
      const result = await db
        .collection('blogposts')
        .updateOne({ slug: post.slug }, { $setOnInsert: { ...post, publishedAt: new Date(), createdAt: new Date(), updatedAt: new Date() } }, { upsert: true });
      created += result.upsertedCount;
    }
    return `${created} starter blog post(s) published`;
  });

  // 6b. The step above created the settings document with only its key. Fill every missing field with its
  // default (ordering providers, moderation rules, report thresholds, VAT) so nothing reads an empty value.
  await once(db, 'mvp-settings-defaults-v1', async () => {
    const stored = ((await db.collection('sitesettings').findOne({ key: 'site' })) ?? {}) as Record<string, unknown>;
    const defaults = new (model(SiteSettings.name, SiteSettingsSchema))({ key: 'site' }).toObject() as Record<string, unknown>;
    const missing = Object.fromEntries(Object.entries(defaults).filter(([field]) => field !== '_id' && stored[field] === undefined));
    await db.collection('sitesettings').updateOne({ key: 'site' }, { $set: { ...missing, updatedAt: new Date() }, $setOnInsert: { createdAt: new Date() } }, { upsert: true });
    return `site settings: ${Object.keys(missing).length} default field(s) filled in`;
  });

  // 6c. What each promotion says matches where it shows, and the Homepage spot comes off sale (the homepage has no
  // offers on it any more). Descriptions an admin has rewritten are kept. Bookings are reported, not touched.
  await once(db, 'promotion-placements-v1', async () => {
    const products = db.collection('promotionproducts');
    const before: [PromotionPlacement, string][] = [
      [PromotionPlacement.TOP_OF_SEARCH, 'First 3 results for a postcode area (e.g. M14)'],
      [PromotionPlacement.CATEGORY_FEATURE, 'Top of a cuisine page in a city'],
      [PromotionPlacement.FLASH_DEAL, '“Ending soon” strip on the homepage and offers page'],
      [PromotionPlacement.HOMEPAGE_SPOT, '“Our top picks” on the homepage'],
    ];
    let reworded = 0;
    for (const [key, description] of before) {
      const now = DEFAULT_PROMOTION_PRODUCTS.find((p) => p.key === key)!.description;
      reworded += (await products.updateOne({ key, description }, { $set: { description: now, updatedAt: new Date() } })).modifiedCount;
    }
    await products.updateOne({ key: PromotionPlacement.HOMEPAGE_SPOT }, { $set: { active: false, updatedAt: new Date() } });
    const open = await db
      .collection('promotions')
      .find({ productKey: PromotionPlacement.HOMEPAGE_SPOT, status: { $in: [...SLOT_HOLDING_PROMOTION_STATUSES, PromotionStatus.PENDING_PAYMENT] }, endsAt: { $gt: new Date() } })
      .toArray();
    const paid = open.filter((b) => b.paymentId && b.price > 0);
    return `${reworded} description(s) updated; Homepage spot off sale; ${open.length} Homepage spot booking(s) still open, ${paid.length} of them paid${paid.length ? ' (cancel them in /admin/promotions to refund)' : ''}`;
  });

  // 6d. The homepage has "Featured offers" now. The spot stays off sale until an admin puts it on sale.
  await once(db, 'homepage-spot-shown-v1', async () => {
    const description = DEFAULT_PROMOTION_PRODUCTS.find((p) => p.key === PromotionPlacement.HOMEPAGE_SPOT)!.description;
    const reworded = await db
      .collection('promotionproducts')
      .updateOne({ key: PromotionPlacement.HOMEPAGE_SPOT, description: 'Not shown at the moment: the homepage has no offers on it' }, { $set: { description, updatedAt: new Date() } });
    return `${reworded.modifiedCount} description(s) updated`;
  });

  // 7. Wallet promotions
  const legacy = await db.collection('promotions').updateMany(
    { dailyRate: { $exists: true }, productKey: { $exists: false }, status: { $in: ['active', 'paused'] } },
    { $set: { status: PromotionStatus.ENDED, endedAt: new Date(), legacy: true } },
  );
  const wallets = await db.collection('wallets').countDocuments({ balance: { $gt: 0 } }).catch(() => 0);
  console.log(`  promotions: ${legacy.modifiedCount} wallet promotion(s) ended; ${wallets} wallet(s) still hold a balance (refund or credit them by hand)`);

  // 8. Cuisines
  let sort = 0;
  for await (const category of db.collection('categories').find({ sortOrder: { $exists: false } }).sort({ businessCount: -1 })) {
    await db.collection('categories').updateOne({ _id: category._id }, { $set: { sortOrder: sort++, active: true } });
  }
  console.log(`  cuisines: ${sort} given sort order`);

  // 8a. The starter cuisines a database doesn't have yet, after its own (once, so a cuisine an admin deleted stays
  // deleted). One already there under a similar name or slug ("Fish and Chips", "burger") is left as it is.
  await once(db, 'starter-cuisines-v1', async () => {
    const existing = await db.collection('categories').find({}, { projection: { name: 1, slug: 1, sortOrder: 1 } }).toArray();
    const known = new Set(existing.flatMap((c) => [comparableCuisine(String(c.slug)), comparableCuisine(String(c.name))]));
    let next = Math.max(-1, ...existing.map((c) => Number(c.sortOrder) || 0)) + 1;
    const now = new Date();
    const missing = STARTER_CUISINES.filter((c) => !known.has(comparableCuisine(c.slug)) && !known.has(comparableCuisine(c.name)));
    if (missing.length) {
      await db.collection('categories').insertMany(
        missing.map((c) => ({ ...c, businessCount: 0, sortOrder: next++, active: true, seoText: cuisineSeoText(c.name), createdAt: now, updatedAt: now })),
      );
    }
    return `${missing.length} cuisine(s) added${missing.length ? `: ${missing.map((c) => c.name).join(', ')}` : ''}`;
  });

  // 9. Websites with nothing published used to be checked weekly. Those already waiting up to a week come due a
  // day after their last check. Left alone: failing or blocked websites (backing off), and configured intervals.
  await once(db, 'daily-website-checks-v1', async () => {
    const hasInterval = { recheckIntervalHours: { $exists: true, $ne: null } };
    const domains = await db.collection('domaincrawlconfigs').distinct('domain', hasInterval);
    const adapters = await db.collection('scraperadapters').distinct('key', hasInterval);
    const result = await db.collection('scrapedwebsites').updateMany(
      {
        nextCheckAt: { $gt: new Date(Date.now() + 24 * 3600_000) },
        lastSuccessfulCheckAt: { $type: 'date' },
        failureCount: { $not: { $gt: 0 } },
        renderBlockedAt: { $exists: false },
        domain: { $nin: domains },
        registrableDomain: { $nin: domains },
        adapterId: { $nin: adapters },
      },
      [{ $set: { nextCheckAt: { $add: ['$lastSuccessfulCheckAt', 24 * 3600_000] } } }],
    );
    return `${result.modifiedCount} website(s) moved from weekly to daily checks`;
  });

  // 9a. The buy-one-get-one-free label used to read "2 for 1". Only the exact old wording changes, so a label a
  // business wrote itself is kept.
  await once(db, 'bogof-label-v1', async () => {
    const result = await db
      .collection('offers')
      .updateMany({ displayLabel: { $regex: /^\s*2[\s-]*for[\s-]*1\s*$/i } }, { $set: { displayLabel: 'Buy 1 Get 1 Free' } });
    return `${result.modifiedCount} offer label(s) changed from "2 for 1" to "Buy 1 Get 1 Free"`;
  });

  // 9b. Merging two listings used to leave the duplicate's websites pointing at the archived duplicate, and an offer
  // imported from a listing's second website took the first website's link.
  await once(db, 'imported-offer-links-v1', async () => {
    const sites = db.collection('scrapedwebsites');
    let branches = 0;
    for await (const merged of db.collection('businesses').find({ mergedInto: { $exists: true, $ne: null } }, { projection: { _id: 1 } })) {
      // Follow a chain of merges to the listing still in use.
      let kept = merged._id;
      for (let hops = 0; hops < 10; hops++) {
        const next = await db.collection('businesses').findOne({ _id: kept }, { projection: { mergedInto: 1 } });
        if (!next?.mergedInto) break;
        kept = next.mergedInto;
      }
      const result = await sites.updateMany(
        { 'businesses.businessRef': merged._id },
        { $set: { 'businesses.$[branch].businessRef': kept } },
        { arrayFilters: [{ 'branch.businessRef': merged._id }] },
      );
      branches += result.modifiedCount;
    }

    let links = 0;
    const offers = db.collection('offers');
    for await (const offer of offers.find({ origin: 'scraper', managedBy: 'scraper', scrapedWebsiteRef: { $exists: true, $ne: null } })) {
      const site = await sites.findOne({ _id: offer.scrapedWebsiteRef }, { projection: { domain: 1, businesses: 1 } });
      if (!site?.domain) continue;
      const current = offer.redemptionUrl as string | undefined;
      if (current && registrableDomain(current) === registrableDomain(site.domain)) continue;
      const business = await db.collection('businesses').findOne({ _id: offer.businessId }, { projection: { orderUrl: 1, website: 1 } });
      const candidate = offer.candidateRef ? await db.collection('extractedoffercandidates').findOne({ _id: offer.candidateRef }, { projection: { branchPaths: 1 } }) : null;
      const sourceUrl = (offer.sources as { url?: string }[] | undefined)?.[0]?.url;
      const link = offerLinkFor(
        { domain: site.domain, businesses: site.businesses },
        business ?? { _id: offer.businessId },
        sourceUrl,
        candidate?.branchPaths?.length ? candidate.branchPaths : undefined,
      );
      if (!link || link === current || registrableDomain(link) !== registrableDomain(site.domain)) continue;
      await offers.updateOne({ _id: offer._id }, { $set: { redemptionUrl: link, ...(offer.code ? {} : { redemptionType: 'direct_link' }) } });
      links++;
    }
    return `${branches} website(s) moved to the listing they were merged into; ${links} imported offer link(s) now point at the website the offer is on`;
  });

  // 9c. Titles and descriptions are built from fields older offers don't have. What an offer says isn't changed.
  await once(db, 'offer-title-fields-v1', async () => {
    const offers = db.collection('offers');
    const candidates = db.collection('extractedoffercandidates');
    let filled = 0;
    let toReview = 0;
    for await (const offer of offers.find({ status: { $ne: 'removed' } })) {
      const candidate = offer.candidateRef ? await candidates.findOne({ _id: offer.candidateRef }) : null;
      const set = titleBackfillOf(offer, candidate);
      if (!Object.keys(set).length) continue;
      await offers.updateOne({ _id: offer._id }, { $set: set });
      filled++;
      if (set.moderationFlags) toReview++;
    }
    for await (const candidate of candidates.find({ offerType: 'free_item', status: { $in: ['pending_review', 'awaiting_merchant_confirmation', 'needs_reextraction'] } })) {
      const flags = unnamedCandidateFlags(candidate);
      if (flags) await candidates.updateOne({ _id: candidate._id }, { $set: { flags } });
    }
    return `${filled} offer(s) given the fields their titles are built from; ${toReview} live one(s) don't say what is free and wait in /admin/offers`;
  });

  // 9d. Only these records, and only while they still say what was wrong.
  await once(db, 'record-corrections-v1', async () => `${await correctRecords(db)} of ${RECORD_CORRECTIONS.length} wrong record(s) corrected`);

  // 9e. The same, for addresses
  await once(db, 'address-corrections-v1', async () => `${await correctRecords(db, ADDRESS_CORRECTIONS)} of ${ADDRESS_CORRECTIONS.length} wrong address(es) corrected`);

  // 9f. The badge used to read "✓ TruOffers verified"
  await once(db, 'badge-wording-v1', async () => {
    const { questions, posts } = await correctBadgeWording(db);
    return `${questions} help question(s) and ${posts} blog post(s) quote the badge as it reads now`;
  });

  // 9g. The same, for the emails an admin has edited
  await once(db, 'badge-wording-emails-v1', async () => `${await correctEmailWording(db)} edited email(s) name the badge as it reads now`);

  // 9h. The same as 9e, for two listed under their county
  await once(db, 'town-corrections-v1', async () => `${await correctRecords(db, TOWN_CORRECTIONS)} of ${TOWN_CORRECTIONS.length} wrong town(s) corrected`);

  // 10. Indexes (create only; nothing is dropped)
  const models: [string, Schema<any>][] = [
    [User.name, UserSchema],
    [LoginEvent.name, LoginEventSchema],
    [Business.name, BusinessSchema],
    [BusinessInvite.name, BusinessInviteSchema],
    [BusinessChangeRequest.name, BusinessChangeRequestSchema],
    [Claim.name, ClaimSchema],
    [ClaimFile.name, ClaimFileSchema],
    [Offer.name, OfferSchema],
    [Plan.name, PlanSchema],
    [Subscription.name, SubscriptionSchema],
    [Payment.name, PaymentSchema],
    [Coupon.name, CouponSchema],
    [StripeEvent.name, StripeEventSchema],
    [Promotion.name, PromotionSchema],
    [PromotionProduct.name, PromotionProductSchema],
    [Boost.name, BoostSchema],
    [Report.name, ReportSchema],
    [ReportCase.name, ReportCaseSchema],
    [BusinessStrike.name, BusinessStrikeSchema],
    [ReportBlock.name, ReportBlockSchema],
    [Notification.name, NotificationSchema],
    [EmailTemplate.name, EmailTemplateSchema],
    [EmailLog.name, EmailLogSchema],
    [SiteSettings.name, SiteSettingsSchema],
    [Category.name, CategorySchema],
    [Area.name, AreaSchema],
    [OfferTypeConfig.name, OfferTypeConfigSchema],
    [SiteContent.name, SiteContentSchema],
    [HelpPage.name, HelpPageSchema],
    [AdminAuditLog.name, AdminAuditLogSchema],
    [BlogPost.name, BlogPostSchema],
    [SupportTicket.name, SupportTicketSchema],
    [Campaign.name, CampaignSchema],
  ];
  for (const [name, schema] of models) await model(name, schema).createIndexes();
  console.log(`  indexes: ensured for ${models.length} collections`);

  console.log('MVP migration complete.');
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
