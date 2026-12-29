import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { Role } from '../common/enums';
import { GeoPoint } from './business.schema';

export type UserDocument = HydratedDocument<User>;

export enum UserStatus {
  ACTIVE = 'active',
  BANNED = 'banned',
  // GDPR erasure: the record stays (audit trails point at it) but holds no personal data
  DELETED = 'deleted',
}

@Schema({ _id: false })
export class TwoFactor {
  @Prop({ default: false }) enabled: boolean;
  // TOTP secret, encrypted like the settings secrets
  @Prop({ select: false }) secretEnc?: string;
  // Set during enrolment, moved to secretEnc once a code from it has been entered
  @Prop({ select: false }) pendingSecretEnc?: string;
  @Prop({ type: Date }) enrolledAt?: Date;
  // The last accepted time step, so a code can't be replayed
  @Prop({ select: false }) lastStep?: number;
}

/** Optional sign-in codes by text message for business and supplier accounts (staff use an authenticator app). */
@Schema({ _id: false })
export class SmsTwoFactor {
  @Prop({ default: false }) enabled: boolean;
  // E.164; codes go here once enabled
  @Prop() phone?: string;
  // The number being confirmed during set-up
  @Prop() pendingPhone?: string;
  @Prop({ type: Date }) enrolledAt?: Date;
  // Without Twilio (development only): the hash of the code we generated instead of Twilio Verify
  @Prop({ select: false }) mockCodeHash?: string;
}

@Schema({ timestamps: true })
export class User {
  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  email: string;

  @Prop()
  phone?: string;

  // Optional: social-login users have no password
  @Prop({ select: false })
  passwordHash?: string;

  // local | google | apple
  @Prop({ default: 'local' })
  provider: string;

  @Prop()
  providerId?: string;

  // The account type. Rights over a business come from its team (Business.members), not from this.
  @Prop({ type: String, enum: Object.values(Role), default: Role.CUSTOMER })
  role: Role;

  @Prop({ type: String, enum: Object.values(UserStatus), default: UserStatus.ACTIVE })
  status: UserStatus;

  @Prop({ type: Date })
  emailVerifiedAt?: Date;

  @Prop({ select: false })
  emailVerifyTokenHash?: string;

  @Prop({ type: Date, select: false })
  emailVerifyExpires?: Date;

  @Prop({ select: false })
  passwordResetTokenHash?: string;

  @Prop({ type: Date, select: false })
  passwordResetExpires?: Date;

  // Sessions issued before this stop working (password reset, ban lifted, 2FA reset)
  @Prop({ type: Date })
  sessionsValidAfter?: Date;

  @Prop({ type: TwoFactor, default: () => ({}) })
  twoFactor: TwoFactor;

  @Prop({ type: SmsTwoFactor, default: () => ({}) })
  smsTwoFactor: SmsTwoFactor;

  @Prop({ type: Date })
  lastLoginAt?: Date;

  @Prop({ type: Date })
  bannedAt?: Date;

  @Prop()
  banReason?: string;

  @Prop({ type: Date })
  deletedAt?: Date;

  // Customer profile fields
  @Prop()
  postcode?: string;

  @Prop({ type: [String], default: [] })
  favouriteCuisines: string[];

  @Prop({ type: [{ type: String }], default: [] })
  savedOffers: string[];

  @Prop({ type: [{ type: String }], default: [] })
  followedBusinesses: string[];

  // Email alerts when a followed takeaway posts an offer
  @Prop({ default: true })
  offerAlerts: boolean;

  // Text-message alerts for the same, to a mobile confirmed with a code (offerAlertPhone)
  @Prop({ default: false })
  offerAlertsSms: boolean;

  @Prop()
  offerAlertPhone?: string;

  // While confirming a new number: the number and (without Twilio, in development) the code's hash
  @Prop({ select: false })
  pendingAlertPhone?: string;

  @Prop({ select: false })
  pendingAlertCodeHash?: string;

  // Marketing consent (PECR): campaigns marked as marketing only reach people who opted in, per channel.
  @Prop({ default: false })
  marketingEmails: boolean;

  @Prop({ default: false })
  marketingSms: boolean;

  // When the consent above last changed, for the record
  @Prop({ type: Date })
  marketingConsentAt?: Date;

  // Consent to deals that takeaways nearby pay to send ("Quiet-day alert", src/addons). Separate from everything
  // above: off until the person turns it on.
  @Prop({ default: false })
  localDeals: boolean;

  // What they agreed to, for the record: when, the question word for word, the weekly limit it gave and the postcode
  // district they were in. Kept after they turn it off, with when they did.
  @Prop({ type: Date })
  localDealsConsentAt?: Date;

  @Prop()
  localDealsWording?: string;

  @Prop()
  localDealsPerWeek?: number;

  // e.g. LS6. Follows the postcode while localDeals is on
  @Prop()
  localDealsArea?: string;

  @Prop({ type: Date })
  localDealsEndedAt?: Date;

  // Kept only while localDeals is on: the postcode's position, rounded to about 1 km
  @Prop({ type: GeoPoint })
  localDealsPoint?: GeoPoint;

  // The latest local deals sent, newest first, for the weekly limit
  @Prop({ type: [Date], default: undefined })
  localDealsSentAt?: Date[];

  @Prop({ type: SchemaTypes.ObjectId, ref: 'AddonOrder' })
  lastLocalDeal?: Types.ObjectId;
}

export const UserSchema = SchemaFactory.createForClass(User);
UserSchema.index({ role: 1 });
UserSchema.index({ followedBusinesses: 1 });
UserSchema.index({ localDealsPoint: '2dsphere' });
