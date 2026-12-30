import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type AddonProductDocument = HydratedDocument<AddonProduct>;
export type AddonOrderDocument = HydratedDocument<AddonOrder>;
export type AddonFileDocument = HydratedDocument<AddonFile>;

export enum AddonKey {
  QUIET_DAY_ALERT = 'quiet_day_alert',
  ORDERING_WEBSITE = 'ordering_website',
  DONE_FOR_YOU = 'done_for_you',
  SOCIAL_POST = 'social_post',
  PROMO_VIDEO = 'promo_video',
}

/** Work that ends in a file: the owner sends photos, we send the file, they approve it (content-orders.service.ts). */
export const CONTENT_KEYS: AddonKey[] = [AddonKey.SOCIAL_POST, AddonKey.PROMO_VIDEO];
/** Everything the team makes for an owner, who approves it: the posts and videos, and the setup of their page (setup-orders.service.ts). */
export const SERVICE_KEYS: AddonKey[] = [AddonKey.DONE_FOR_YOU, ...CONTENT_KEYS];

/**
 * alert: paid, and sent by TruOffers at the time the owner picked. service: paid, and done by the team.
 * enquiry: a request the team follows up; nothing is charged through TruOffers.
 */
export const ADDON_KINDS = ['alert', 'service', 'enquiry'] as const;
export type AddonKind = (typeof ADDON_KINDS)[number];

export enum AddonOrderStatus {
  PENDING_PAYMENT = 'pending_payment',
  // Alerts: paid and waiting for an admin to look, waiting for their time, then going out
  PENDING_APPROVAL = 'pending_approval',
  SCHEDULED = 'scheduled',
  SENDING = 'sending',
  // Services and enquiries: waiting for the team, then being worked on
  NEW = 'new',
  // Services: the team asked the owner something, or finished and the owner has to look at it
  WAITING_FOR_OWNER = 'waiting_for_owner',
  IN_PROGRESS = 'in_progress',
  READY_TO_CHECK = 'ready_to_check',
  DONE = 'done',
  CANCELLED = 'cancelled',
}

/** Work that isn't finished, whoever has to do the next thing. */
export const OPEN_WORK = [AddonOrderStatus.NEW, AddonOrderStatus.WAITING_FOR_OWNER, AddonOrderStatus.IN_PROGRESS, AddonOrderStatus.READY_TO_CHECK];

/** What the owner sent that the team hasn't acted on: an answer, changes they want, or their approval of a page (the poster is next). */
export type OwnerSent = 'reply' | 'changes' | 'approval';

/** What the team asked and the owner answered. Changes they want are in here too, except for posts and videos (changeRequest). */
export interface OrderMessage {
  from: 'team' | 'owner';
  text: string;
  at: Date;
}

/** What the team wrote for a takeaway's page (setup-orders.service.ts). Nothing in it is public until the owner approves it. */
export interface SetupDraft {
  // Only what is different from the page: these replace what is on it
  description?: string;
  openingHours?: Record<string, string>;
  logoUrl?: string;
  coverUrl?: string;
  photos?: string[];
  menuPdfUrl?: string;
  // Added to the dishes already on the page
  menu?: { _id: Types.ObjectId; section: string; name: string; description?: string; price: number }[];
}

/** Where in the dashboard an owner asked about Foodbell. */
export const LEAD_PLACES = ['home', 'profile', 'offer_posted', 'addons'] as const;
export type LeadPlace = (typeof LEAD_PLACES)[number];

/** What an owner who asked about Foodbell checked and agreed to, and whether it reached the Foodbell team (foodbell-leads.service.ts). */
export interface FoodbellLead {
  takeaway: string;
  // Goes when they delete their account
  name?: string;
  agreedAt: Date;
  wording: string;
  place: LeadPlace;
  // Why it was offered to them, and the link that has the problem
  reason: string;
  orderUrl?: string;
  emailedTo?: string;
  emailedAt?: Date;
  // As EmailService.send answers; no_address when none was set
  emailResult?: string;
}

/** What an owner can buy besides a plan or a promotion. Edited in /admin/addons; the alert in /admin/promotions. */
@Schema({ timestamps: true })
export class AddonProduct {
  @Prop({ type: String, enum: Object.values(AddonKey), required: true, unique: true })
  key: AddonKey;

  @Prop({ type: String, enum: ADDON_KINDS, required: true })
  kind: AddonKind;

  @Prop({ required: true })
  name: string;

  @Prop({ default: '' })
  description: string;

  // Pounds, before VAT unless prices are set to include it (BillingService.breakdown)
  @Prop({ required: true })
  price: number;

  // alert | one-off | month
  @Prop({ required: true })
  per: string;

  // What one costs us, before VAT (e.g. video credits). The price can't go to or below it. Never sent to owners.
  @Prop()
  cost?: number;

  // Alerts only: not sold, or sent, to fewer people than this
  @Prop()
  minReach?: number;

  // Alerts only: an admin looks at each one before it goes out
  @Prop()
  approvalRequired?: boolean;

  // Alerts only: the most a customer gets in any 7 days, from all takeaways together
  @Prop()
  perWeek?: number;

  // Posts and videos only: working days until the first version is ready. Owners see it before they pay
  @Prop()
  deliveryDays?: number;

  // Foodbell only: where each lead is emailed, and what owners read after the price. It goes on sale once both are set
  @Prop()
  leadEmail?: string;

  @Prop()
  setupTerms?: string;

  // Takeaways that can try it while it is off sale. Their alerts only go to their own team and staff
  @Prop({ type: [{ type: SchemaTypes.ObjectId, ref: 'Business' }], default: undefined })
  testBusinessIds?: Types.ObjectId[];

  @Prop({ default: true })
  active: boolean;

  @Prop({ default: 0 })
  sortOrder: number;
}

export const AddonProductSchema = SchemaFactory.createForClass(AddonProduct);

/** One add-on bought or asked for by a business. */
@Schema({ timestamps: true })
export class AddonOrder {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Business', required: true, index: true })
  businessId: Types.ObjectId;

  @Prop({ type: String, enum: Object.values(AddonKey), required: true })
  productKey: AddonKey;

  @Prop({ type: String, enum: ADDON_KINDS, required: true })
  kind: AddonKind;

  // The product's name when it was ordered
  @Prop({ required: true })
  name: string;

  @Prop({ type: String, enum: Object.values(AddonOrderStatus), default: AddonOrderStatus.PENDING_PAYMENT, index: true })
  status: AddonOrderStatus;

  // Pounds, as on the product when it was ordered
  @Prop({ default: 0 })
  price: number;

  @Prop({ default: 'one-off' })
  per: string;

  // The deal an alert sends, or the one a post or video is about
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Offer' })
  offerId?: Types.ObjectId;

  // What the owner told us, and the number to reach them on
  @Prop() brief?: string;
  @Prop() contactPhone?: string;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User' })
  createdBy?: Types.ObjectId;

  // Booked by a takeaway on the product's test list
  @Prop() test?: boolean;

  @Prop() stripeCheckoutSessionId?: string;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Payment' }) paymentId?: Types.ObjectId;
  @Prop({ type: Date }) paidAt?: Date;

  // ---- Alerts ----
  @Prop({ type: Date }) sendAt?: Date;
  // Only people in this postcode district, e.g. LS6; everyone within the takeaway's search radius when empty
  @Prop() area?: string;
  @Prop({ type: Date }) approvedAt?: Date;
  // How many people could get it when sending began, and how many did
  @Prop() audience?: number;
  @Prop({ default: 0 }) sentPush: number;
  @Prop({ default: 0 }) sentEmail: number;
  // Resume point: people are sent to in _id order, so a restart carries on after the last one done
  @Prop({ type: SchemaTypes.ObjectId }) cursor?: Types.ObjectId;
  // Held while one process sends, so two never send the same alert at once
  @Prop({ type: Date }) lockedUntil?: Date;

  // ---- Services and enquiries ----
  // Where the owner finds the finished work, for orders that don't end in a file or a page
  @Prop() resultUrl?: string;
  // Between staff
  @Prop() staffNote?: string;
  @Prop({ type: [{ from: String, text: String, at: Date }], _id: false, default: undefined }) messages?: OrderMessage[];
  @Prop({ type: String, enum: ['reply', 'changes', 'approval'] }) ownerSent?: OwnerSent;
  @Prop({ type: Date }) ownerSentAt?: Date;
  @Prop({ type: Date }) ownerApprovedAt?: Date;

  // ---- Foodbell ----
  @Prop({
    type: { takeaway: String, name: String, agreedAt: Date, wording: String, place: String, reason: String, orderUrl: String, emailedTo: String, emailedAt: Date, emailResult: String },
    _id: false,
  })
  lead?: FoodbellLead;

  // ---- Done-for-you setup ----
  @Prop() offersWanted?: string;
  // Where their menu is online, when they didn't upload it
  @Prop() menuUrl?: string;
  // Where the QR poster goes
  @Prop() deliveryAddress?: string;
  @Prop({ type: SchemaTypes.Mixed }) setup?: SetupDraft;
  // Offers the team wrote for it: drafts until the owner approves them
  @Prop({ type: [{ type: SchemaTypes.ObjectId, ref: 'Offer' }], default: undefined }) offerIds?: Types.ObjectId[];
  // When the owner was last asked to check it. They approve what they were shown then
  @Prop({ type: Date }) readyAt?: Date;
  @Prop({ type: Date }) posterSentAt?: Date;

  // ---- Posts and videos ----
  // The owner said they may use the photos: when, and in which words
  @Prop({ type: Date }) rightsConfirmedAt?: Date;
  @Prop() rightsWording?: string;
  // As on the product when it was ordered, and the day it makes since payment
  @Prop() deliveryDays?: number;
  @Prop({ type: Date }) dueAt?: Date;
  // The finished file, as last uploaded
  @Prop({ type: SchemaTypes.ObjectId, ref: 'AddonFile' }) resultFileId?: Types.ObjectId;
  // The one round of changes the price includes, once it is used
  @Prop({ type: { text: String, at: Date, by: SchemaTypes.ObjectId }, _id: false }) changeRequest?: { text: string; at: Date; by: Types.ObjectId };
  // Whether TruOffers may post it on its own social media: their last answer, and the question they answered
  @Prop({ type: { allowed: Boolean, at: Date, by: SchemaTypes.ObjectId, wording: String }, _id: false }) socialUse?: { allowed: boolean; at: Date; by: Types.ObjectId; wording: string };

  @Prop({ type: Date }) startedAt?: Date;
  @Prop({ type: Date }) finishedAt?: Date;
  @Prop({ type: Date }) cancelledAt?: Date;
  // Shown to the owner
  @Prop() cancelReason?: string;

  // Owed back since, tried last, and paid back at
  @Prop({ type: Date }) refundDueAt?: Date;
  @Prop({ type: Date }) refundTriedAt?: Date;
  @Prop({ type: Date }) refundedAt?: Date;
}

export const AddonOrderSchema = SchemaFactory.createForClass(AddonOrder);
AddonOrderSchema.index({ status: 1, sendAt: 1 });
AddonOrderSchema.index({ createdAt: -1 });

export enum AddonFileKind {
  // From the owner
  LOGO = 'logo',
  PHOTO = 'photo',
  MENU = 'menu',
  // From the team
  RESULT = 'result',
}

/** A file on a service's order. Private: only opened with a link we sign for the owner or for staff. */
@Schema({ timestamps: true })
export class AddonFile {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Business', required: true, index: true })
  businessId: Types.ObjectId;

  // Set when the order is placed: photos are uploaded before that
  @Prop({ type: SchemaTypes.ObjectId, ref: 'AddonOrder', index: true })
  orderId?: Types.ObjectId;

  @Prop({ type: String, enum: Object.values(AddonFileKind), required: true })
  kind: AddonFileKind;

  @Prop({ required: true })
  storageKey: string;

  @Prop({ required: true })
  name: string;

  @Prop({ required: true })
  size: number;

  // From the team to the owner, with a finished file
  @Prop() note?: string;

  // Setups: the copy a takeaway's page can show, once the team has used the file
  @Prop() publicUrl?: string;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User' })
  uploadedBy?: Types.ObjectId;

  // Deleted after this, unless the order it is for gets paid
  @Prop({ type: Date, index: true })
  removeAfter?: Date;
}

export const AddonFileSchema = SchemaFactory.createForClass(AddonFile);
