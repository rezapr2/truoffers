import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type AddonProductDocument = HydratedDocument<AddonProduct>;
export type AddonOrderDocument = HydratedDocument<AddonOrder>;

export enum AddonKey {
  QUIET_DAY_ALERT = 'quiet_day_alert',
  ORDERING_WEBSITE = 'ordering_website',
  DONE_FOR_YOU = 'done_for_you',
  SOCIAL_POST = 'social_post',
  PROMO_VIDEO = 'promo_video',
}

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
  IN_PROGRESS = 'in_progress',
  DONE = 'done',
  CANCELLED = 'cancelled',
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

  // Alerts only: takeaways that can try it while it is off sale. Theirs only ever go to their own team and to staff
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

  @Prop() stripeCheckoutSessionId?: string;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Payment' }) paymentId?: Types.ObjectId;
  @Prop({ type: Date }) paidAt?: Date;

  // ---- Alerts ----
  @Prop({ type: Date }) sendAt?: Date;
  // Only people in this postcode district, e.g. LS6; everyone within the takeaway's search radius when empty
  @Prop() area?: string;
  // Booked by a takeaway on the product's test list
  @Prop() test?: boolean;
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
  // Where the owner finds the finished work, e.g. the video
  @Prop() resultUrl?: string;
  // Between staff
  @Prop() staffNote?: string;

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
