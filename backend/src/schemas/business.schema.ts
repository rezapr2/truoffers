import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { LOCATION_ACCURACIES, LocationAccuracy } from '../common/postcode.util';
import { MAX_SEARCH_RADIUS_MILES, MIN_SEARCH_RADIUS_MILES } from '../common/search-radius';
import { BusinessMemberRole, BusinessSource, BusinessStatus, VerificationLevel } from '../common/enums';

export type BusinessDocument = HydratedDocument<Business>;

@Schema({ _id: false })
export class GeoPoint {
  @Prop({ type: String, enum: ['Point'], default: 'Point' })
  type: string;

  // [lng, lat]
  @Prop({ type: [Number], required: true })
  coordinates: number[];
}

@Schema({ _id: false })
export class OpeningHours {
  @Prop() monday?: string;
  @Prop() tuesday?: string;
  @Prop() wednesday?: string;
  @Prop() thursday?: string;
  @Prop() friday?: string;
  @Prop() saturday?: string;
  @Prop() sunday?: string;
}

// What a takeaway does on one date (YYYY-MM-DD, UK) in place of its usual hours: "12:00–18:00" or "Closed"
@Schema({ _id: false })
export class HolidayHours {
  @Prop({ required: true }) date: string;
  @Prop({ required: true }) hours: string;
}
export const HolidayHoursSchema = SchemaFactory.createForClass(HolidayHours);

@Schema({ _id: false })
export class ReviewsCache {
  @Prop({ default: 'google' })
  provider: string;

  @Prop({ default: 0 })
  rating: number;

  @Prop({ default: 0 })
  count: number;

  @Prop()
  lastSync?: Date;
}

// Set when a listing was created from an imported website; drives the public "Imported from" notice.
@Schema({ _id: false })
export class ImportSource {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'ScrapedWebsite', required: true })
  scrapedWebsiteRef: Types.ObjectId;

  @Prop({ required: true })
  domain: string;

  @Prop({ type: Date, required: true })
  importedAt: Date;

  @Prop({ type: Date })
  lastCheckedAt?: Date;
}

// One person on the business's team. Owners can buy plans, promote and manage the team; staff run offers and the profile.
@Schema({ _id: false })
export class BusinessMember {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, enum: Object.values(BusinessMemberRole), required: true })
  role: BusinessMemberRole;

  @Prop({ type: Date, default: () => new Date() })
  addedAt: Date;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User' })
  invitedBy?: Types.ObjectId;
}
export const BusinessMemberSchema = SchemaFactory.createForClass(BusinessMember);

@Schema({ _id: false })
export class SocialLinks {
  @Prop() facebook?: string;
  @Prop() instagram?: string;
  @Prop() tiktok?: string;
  @Prop() x?: string;
}

// A moderator's suggestion, or three upheld reports in 90 days: a super admin or admin decides.
@Schema({ _id: false })
export class SuspensionReview {
  @Prop({ type: Date, required: true }) flaggedAt: Date;
  @Prop({ required: true }) reason: string;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User' }) flaggedBy?: Types.ObjectId;
  @Prop({ type: Date }) resolvedAt?: Date;
  @Prop() resolution?: string;
}

// The business's Foodbell store, when the owner connected it (src/foodbell). Foodbell is the ordering platform
// the blueprint's §27 hooks point at: profile, hours, menu and deals are mirrored from it.
// Why a sync failed is for admins, who read it with lean(): it is left out wherever a business is sent to its team.
@Schema({
  _id: false,
  toJSON: {
    transform: (_doc: unknown, json: Record<string, unknown>) => {
      delete json.lastSyncError;
      return json;
    },
  },
})
export class FoodbellConnection {
  @Prop({ required: true }) storeId: string;
  @Prop() domain?: string;
  // connected | disconnected
  @Prop({ default: 'connected' }) status: string;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User' }) connectedBy?: Types.ObjectId;
  @Prop({ type: Date }) connectedAt?: Date;
  @Prop({ type: Date }) lastSyncAt?: Date;
  @Prop() lastSyncError?: string;
  // What the last sync did, for the owner's Foodbell page
  @Prop({ type: Object }) lastSyncSummary?: Record<string, unknown>;
}

// Whether the order link opens (src/addons/order-links.service.ts). For the owner, never public.
@Schema({ _id: false })
export class OrderLinkCheck {
  // The link that was checked: a changed one starts again
  @Prop({ required: true }) url: string;
  // Checks in a row, on different days, that found it broken
  @Prop({ default: 0 }) failures: number;
  @Prop({ type: Date, required: true }) checkedAt: Date;
}

// Typed in by the takeaway or an admin, mirrored from Foodbell, or collected from the takeaway's website or Google
export const HOURS_SOURCES = ['manual', 'foodbell', 'website', 'google'] as const;
export type HoursSource = (typeof HOURS_SOURCES)[number];

// England and Northern Ireland, Wales (bilingual badge), Scotland (Pass or Improvement Required)
export const HYGIENE_SCHEMES = ['fhrs', 'fhrs_wales', 'fhis'] as const;
export type HygieneScheme = (typeof HYGIENE_SCHEMES)[number];

@Schema({ timestamps: true })
export class Business {
  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, unique: true })
  slug: string;

  @Prop()
  description?: string;

  @Prop({ type: String, enum: Object.values(BusinessStatus), default: BusinessStatus.ACTIVE })
  status: BusinessStatus;

  // 0 unclaimed, 1 claim pending, 2 verified, 3 verified plus (see VerificationLevel). Only a moderator reaches 2.
  @Prop({ type: Number, enum: [0, 1, 2, 3], default: VerificationLevel.UNCLAIMED, index: true })
  verificationLevel: VerificationLevel;

  @Prop({ type: Date })
  verifiedAt?: Date;

  // Twelve months after verification the owner is asked to verify again; the badge stays meanwhile.
  @Prop({ type: Date })
  reverificationDueAt?: Date;

  @Prop({ type: Date })
  reverificationNotifiedAt?: Date;

  // A second person passed the phone check while the listing had an owner: edits wait for an admin.
  @Prop({ default: false })
  frozen: boolean;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Claim' })
  disputeClaimId?: Types.ObjectId;

  // The plan picked during business sign-up, before verification; offered at checkout once verified
  @Prop()
  plannedPlanKey?: string;

  @Prop({ type: String, enum: Object.values(BusinessSource), default: BusinessSource.ADMIN })
  source: BusinessSource;

  @Prop({ default: 0 })
  trustScore: number;

  // The primary owner (who claimed it). The whole team, owners included, is in `members`.
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User' })
  ownerId?: Types.ObjectId;

  @Prop({ type: [BusinessMemberSchema], default: [] })
  members: BusinessMember[];

  @Prop({ type: [SchemaTypes.ObjectId], ref: 'Category', default: [] })
  categories: Types.ObjectId[];

  // Primary location (MVP: single location; multi-branch in V2)
  @Prop()
  address?: string;

  @Prop({ required: true, uppercase: true, trim: true })
  postcode: string;

  // Outward code, e.g. "M14" — used for area search
  @Prop({ uppercase: true, index: true })
  postcodeArea?: string;

  @Prop({ index: true, trim: true })
  town?: string;

  @Prop({ type: GeoPoint })
  location?: GeoPoint;

  // The profile's map needs `postcode`: a district's centre would put the pin in the wrong street (src/locations)
  @Prop({ type: String, enum: LOCATION_ACCURACIES })
  locationAccuracy?: LocationAccuracy;

  // When src/locations last looked the postcode up
  @Prop({ type: Date })
  locationCheckedAt?: Date;

  // How far from a visitor's postcode the listing and its offers are still shown, and announced to app users
  // (common/search-radius.ts). Set by admins only; absent means the default. Not how far they deliver: that is
  // deliveryRadiusMiles.
  @Prop({ min: MIN_SEARCH_RADIUS_MILES, max: MAX_SEARCH_RADIUS_MILES })
  searchRadiusMiles?: number;

  @Prop()
  phone?: string;

  @Prop()
  email?: string;

  @Prop()
  website?: string;

  // Direct ordering link (Foodbell or own site)
  @Prop()
  orderUrl?: string;

  @Prop({ type: OrderLinkCheck })
  orderLinkCheck?: OrderLinkCheck;

  // Their owner said "Not now" to the Foodbell card (src/addons/foodbell-leads.service.ts)
  @Prop({ type: Date })
  foodbellDismissedAt?: Date;

  // Shown as the separate "Foodbell partner" tag; never stands in for TruOffers verification.
  @Prop({ default: false })
  isFoodbellClient: boolean;

  @Prop({ default: true })
  delivery: boolean;

  @Prop({ default: true })
  collection: boolean;

  // Shown on the profile: how far they deliver, or which districts ("LS1, LS6"), and the smallest delivery order
  @Prop({ min: 0, max: 50 })
  deliveryRadiusMiles?: number;

  @Prop({ type: [String], default: undefined })
  deliveryAreas?: string[];

  @Prop({ min: 0, max: 200 })
  minOrder?: number;

  @Prop({ type: SocialLinks, default: () => ({}) })
  socialLinks: SocialLinks;

  // An uploaded PDF menu, as well as or instead of menu sections
  @Prop()
  menuPdfUrl?: string;

  @Prop({ type: OpeningHours })
  openingHours?: OpeningHours;

  // Where the hours came from (src/opening-hours). Absent on hours typed in before this was kept: treated as `manual`.
  @Prop({ type: String, enum: HOURS_SOURCES })
  openingHoursSource?: HoursSource;

  // When the website or Google last confirmed them
  @Prop({ type: Date })
  openingHoursCheckedAt?: Date;

  // Set by the takeaway or an admin only, by date. On a bank holiday without any the site says "Hours may differ today"
  // rather than go by the usual week (frontend/lib/offer-display.ts).
  @Prop({ type: [HolidayHoursSchema], default: undefined })
  holidayHours?: HolidayHours[];

  @Prop()
  logoUrl?: string;

  // 'website' when the robot took the logo from the takeaway's website (scraper/lifecycle/website-logos.ts) and may
  // replace it when the website's changes; absent when a person uploaded it, which the robot never touches
  @Prop({ type: String, enum: ['website'] })
  logoSource?: 'website';

  // The image on the website a robot-taken logo is a copy of
  @Prop()
  logoSourceUrl?: string;

  // A website image a person took off the listing: never taken again (a different one on the website still is)
  @Prop()
  logoRejectedUrl?: string;

  @Prop()
  coverUrl?: string;

  @Prop({ type: [String], default: [] })
  photos: string[];

  @Prop({ type: ReviewsCache, default: () => ({}) })
  reviews: ReviewsCache;

  // Google Places ID — resolved automatically on first review sync
  @Prop()
  googlePlaceId?: string;

  @Prop({ default: 0 })
  followerCount: number;

  // Denormalised for list cards
  @Prop({ default: 0 })
  activeOfferCount: number;

  @Prop({ default: false })
  featured: boolean;

  // ---- Normalised identity, derived from name/phone/postcode/website (see common/business-identity.ts) ----

  @Prop({ index: true })
  phoneE164?: string;

  @Prop()
  postcodeCanonical?: string;

  @Prop()
  nameNormalized?: string;

  @Prop({ index: true })
  websiteHost?: string;

  @Prop({ type: ImportSource })
  importSource?: ImportSource;

  // ---- Food hygiene rating, kept in step with the Food Standards Agency's register (src/hygiene) ----

  // The agency's establishment id: matched by name and postcode, or picked by the owner during verification
  @Prop()
  fhrsId?: string;

  // "0" to "5"; Pass or ImprovementRequired in Scotland; AwaitingInspection, AwaitingPublication or Exempt
  @Prop()
  fhrsRating?: string;

  @Prop({ type: Date })
  fhrsRatingDate?: Date;

  // The listing's postcode when an admin picked fhrsId by hand. The entry is then kept whatever name it is
  // under, until the takeaway moves; absent when it was matched by name.
  @Prop()
  fhrsPickedPostcode?: string;

  // Which official badge to show; absent until the register has been read
  @Prop({ type: String, enum: HYGIENE_SCHEMES })
  fhrsScheme?: HygieneScheme;

  // Absent: waiting for a check
  @Prop({ type: Date, index: true })
  fhrsCheckedAt?: Date;

  // ---- Admin ----

  @Prop({ type: Date })
  suspendedAt?: Date;

  @Prop()
  suspensionReason?: string;

  // What it was before, so that lifting the suspension doesn't publish a listing that wasn't public
  @Prop({ type: String, enum: Object.values(BusinessStatus) })
  suspendedFrom?: BusinessStatus;

  @Prop({ type: SuspensionReview })
  suspensionReview?: SuspensionReview;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Business' })
  mergedInto?: Types.ObjectId;

  @Prop()
  stripeCustomerId?: string;

  @Prop({ type: FoodbellConnection })
  foodbell?: FoodbellConnection;
}

export const BusinessSchema = SchemaFactory.createForClass(Business);
// A different name, postcode or register entry may mean a different rating: check again
BusinessSchema.pre('save', function () {
  if (!this.isNew && ['name', 'postcode', 'fhrsId'].some((field) => this.isModified(field))) this.set('fhrsCheckedAt', undefined);
});
BusinessSchema.index({ location: '2dsphere' });
BusinessSchema.index({ name: 'text', description: 'text' });
BusinessSchema.index({ 'members.userId': 1 });
// Phone is deliberately not unique: branches of one takeaway often share an ordering line.
BusinessSchema.index(
  { postcodeCanonical: 1, nameNormalized: 1 },
  {
    unique: true,
    partialFilterExpression: {
      postcodeCanonical: { $type: 'string' },
      nameNormalized: { $type: 'string' },
    },
  },
);
