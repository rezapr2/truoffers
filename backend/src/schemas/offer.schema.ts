import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { DiscountType, OfferRejectReason, OfferStatus, RedemptionType } from '../common/enums';
import {
  OfferManagedBy,
  OfferOrigin,
  OfferVerification,
  WEEKDAYS,
  Weekday,
} from '../common/scraper.enums';
import type { FieldEvidence } from '../scraper/extraction/adapter.types';
import { applyOfferLifecycleGuard } from './offer-lifecycle.guard';

export type OfferDocument = HydratedDocument<Offer>;

// Where an imported value was found. Excerpts are capped at 500 characters when built.
@Schema({ _id: false })
export class OfferSource {
  @Prop({ required: true })
  url: string;

  @Prop()
  pageTitle?: string;

  @Prop({ default: '' })
  excerpt: string;

  @Prop({ type: Date, required: true })
  checkedAt: Date;
}
export const OfferSourceSchema = SchemaFactory.createForClass(OfferSource);

// `collection` (the collection-eligible flag) predates this and shadows a reserved Mongoose name.
@Schema({ timestamps: true, suppressReservedKeysWarning: true })
export class Offer {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Business', required: true, index: true })
  businessId: Types.ObjectId;

  @Prop({ required: true, trim: true })
  title: string;

  @Prop()
  description?: string;

  // The offer in its own words, never edited here: as its website shows it, or as its owner typed it. Shown under
  // "Offer details". Unset when the website only holds the offer as data.
  @Prop()
  originalText?: string;

  @Prop({ type: String, enum: Object.values(DiscountType), required: true })
  discountType: DiscountType;

  // percent => 20 means 20% ; fixed => 5 means £5
  @Prop({ default: 0 })
  value: number;

  // What `value` is in, for the types that can be either (15% or £2 off collection orders)
  @Prop({ type: String, enum: ['percent', 'pounds'] })
  valueUnit?: 'percent' | 'pounds';

  // "Up to 30% off" rather than 30% off
  @Prop()
  upTo?: boolean;

  // The most the discount takes off, in pounds
  @Prop()
  maxDiscount?: number;

  // What is free, or what the deal is on, in a few words ("Naan", "All pizzas"). Unset for a discount on the order.
  @Prop()
  item?: string;

  // Short display label e.g. "20% off", "Buy 1 Get 1 Free", "Free del."
  @Prop({ required: true })
  displayLabel: string;

  @Prop({ default: 0 })
  minOrder: number;

  @Prop({ type: String, enum: Object.values(RedemptionType), required: true })
  redemptionType: RedemptionType;

  @Prop()
  code?: string;

  @Prop()
  redemptionUrl?: string;

  @Prop()
  terms?: string;

  @Prop({ type: [String], default: [] })
  excludedItems: string[];

  @Prop({ default: true })
  collection: boolean;

  @Prop({ default: true })
  delivery: boolean;

  // The order types the offer says it is for. Unset when it doesn't say, while the two flags above are then on.
  @Prop({ type: [String], enum: ['collection', 'delivery'], default: undefined })
  orderTypes?: ('collection' | 'delivery')[];

  @Prop({ type: Date })
  startsAt?: Date;

  @Prop({ type: Date })
  endsAt?: Date;

  // Limited quantity cap (0 = unlimited)
  @Prop({ default: 0 })
  maxRedemptions: number;

  @Prop({ default: 0 })
  redemptionCount: number;

  @Prop({ type: String, enum: Object.values(OfferStatus), default: OfferStatus.PENDING })
  status: OfferStatus;

  // The moderator's reason when rejecting, shown to the business
  @Prop()
  moderationNote?: string;

  @Prop({ type: String, enum: Object.values(OfferRejectReason) })
  rejectReasonCode?: OfferRejectReason;

  // Why an offer that could have auto-published went to the queue instead (banned word, discount, link)
  @Prop({ type: [String], default: undefined })
  moderationFlags?: string[];

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User' })
  approvedBy?: Types.ObjectId;

  @Prop({ type: Date })
  approvedAt?: Date;

  // First went live
  @Prop({ type: Date })
  publishedAt?: Date;

  // Saved while the business is not verified yet: submitted automatically once it is (spec "Rules for the developer")
  @Prop({ default: false })
  submitWhenVerified: boolean;

  @Prop()
  imageUrl?: string;

  // Shown in "Featured" placements by an admin
  @Prop({ default: false })
  featured: boolean;

  @Prop({ type: Date })
  expiryWarnedAt?: Date;

  @Prop({ type: Date })
  hiddenByReportsAt?: Date;

  // Analytics counters (denormalised for fast dashboards)
  @Prop({ default: 0 })
  impressions: number;

  @Prop({ default: 0 })
  flips: number;

  @Prop({ default: 0 })
  detailViews: number;

  @Prop({ default: 0 })
  orderClicks: number;

  // ---- Provenance and lifecycle (imported offers) ----

  @Prop({ type: String, enum: Object.values(OfferOrigin), default: OfferOrigin.MERCHANT, index: true })
  origin: OfferOrigin;

  @Prop({ type: String, enum: Object.values(OfferVerification), default: OfferVerification.UNVERIFIED })
  verification: OfferVerification;

  @Prop({ type: String, enum: Object.values(OfferManagedBy) })
  managedBy?: OfferManagedBy;

  @Prop({ type: [OfferSourceSchema], default: [] })
  sources: OfferSource[];

  @Prop({ type: Object, default: {} })
  evidence: Record<string, FieldEvidence>;

  @Prop()
  adapterId?: string;

  @Prop()
  adapterVersion?: string;

  @Prop()
  confidenceScore?: number;

  @Prop()
  contentFingerprint?: string;

  // businessId:contentFingerprint while the offer is live; maintained by the lifecycle guard.
  @Prop()
  dedupeKey?: string;

  @Prop({ type: Date })
  lastCheckedAt?: Date;

  @Prop({ default: false })
  sourceChanged: boolean;

  // The website's version its owner has already changed or answered, so it isn't suggested to them again
  @Prop()
  settledFingerprint?: string;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'ExtractedOfferCandidate' })
  candidateRef?: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'ScrapedWebsite', index: true })
  scrapedWebsiteRef?: Types.ObjectId;

  // Shown publicly as "Imported from <domain>".
  @Prop()
  sourceDomain?: string;

  // A deal mirrored from the business's ordering platform (src/foodbell): which deal, and a hash of what was last
  // applied so an unchanged deal is not re-submitted. Edited at the source, not on TruOffers.
  @Prop({ type: Object })
  external?: { provider: string; id: string; hash?: string };

  // The spec offer type when discountType alone can't express it.
  @Prop()
  offerTypeRaw?: string;

  @Prop({ type: [String], enum: WEEKDAYS, default: undefined })
  eligibleWeekdays?: Weekday[];

  @Prop()
  dailyStartTime?: string;

  @Prop()
  dailyEndTime?: string;

  @Prop()
  newCustomersOnly?: boolean;

  @Prop()
  freeItem?: string;

  @Prop({ type: [String], default: undefined })
  applicableProducts?: string[];

  @Prop()
  originalPrice?: number;

  @Prop()
  promotionalPrice?: number;

  @Prop()
  requiredSpend?: number;

  @Prop({ type: Date })
  expiredAt?: Date;

  @Prop({ type: Date })
  removedAt?: Date;

  @Prop()
  removedReason?: string;

  @Prop({ type: Date })
  excerptsRedactedAt?: Date;

  // ---- Rechecks (spec §9/§10) ----

  // Consecutive successful checks of the website that did not find this offer.
  @Prop({ default: 0 })
  absentChecks: number;

  // The last successful check that found the offer.
  @Prop({ type: Date })
  lastSeenAt?: Date;

  // When the offer entered its current recheck state (possibly_removed, expiry_review, revision_pending).
  @Prop({ type: Date })
  recheckStateAt?: Date;
}

export const OfferSchema = SchemaFactory.createForClass(Offer);
OfferSchema.index({ status: 1, endsAt: 1 });
OfferSchema.index({ status: 1, startsAt: 1 });
OfferSchema.index({ businessId: 1, status: 1 });
OfferSchema.index({ businessId: 1, contentFingerprint: 1 });
OfferSchema.index({ businessId: 1, 'external.provider': 1, 'external.id': 1 }, { sparse: true });
OfferSchema.index({ scrapedWebsiteRef: 1, status: 1 });
OfferSchema.index(
  { dedupeKey: 1 },
  { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } },
);
applyOfferLifecycleGuard(OfferSchema);
