import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { FoodbellMatch, PhoneCheck } from './claim.schema';

export type OnboardingDocument = HydratedDocument<Onboarding>;

/** With who runs the store, to fill in the account form once they have proved it is them. Not kept on the claim. */
@Schema({ _id: false })
export class OnboardingFoodbell extends FoodbellMatch {
  @Prop() ownerName?: string;
  @Prop() ownerEmail?: string;
}

/**
 * A business sign-up in progress: (1) which takeaway, (2) the phone check to the shop line, (3) the account,
 * (4) the plan. It starts before anyone has an account, so it is found by a secret token the browser keeps
 * (stored hashed here), and it lets someone leave and carry on later. Steps 1 and 2 live only here; step 3
 * opens the real claim (with the phone check already done) and links it.
 */
@Schema({ timestamps: true })
export class Onboarding {
  @Prop({ required: true, unique: true })
  tokenHash: string;

  // Step 1: an existing listing...
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Business' })
  businessId?: Types.ObjectId;

  // ...or the details of a takeaway that isn't listed yet (created only once the account exists)
  @Prop({ type: SchemaTypes.Mixed })
  newBusiness?: Record<string, unknown>;

  // The sign-up adds a takeaway rather than claiming a listed one. Kept after step 3, when newBusiness has gone.
  @Prop()
  addsListing?: boolean;

  // Set when the takeaway is a verified Foodbell store: the code can go to the number Foodbell has on file
  @Prop({ type: OnboardingFoodbell })
  foodbell?: OnboardingFoodbell;

  // Which number the last code went to: the shop line, or the owner's number on Foodbell
  @Prop({ type: String, enum: ['shop', 'foodbell'] })
  codeTo?: 'shop' | 'foodbell';

  // Step 2: the code to the shop line (the listing's number, or the one given for a new business)
  @Prop({ type: PhoneCheck, default: () => ({}) })
  phoneCheck: PhoneCheck;

  // Step 3
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User' })
  userId?: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Claim' })
  claimId?: Types.ObjectId;

  // Step 4
  @Prop()
  planKey?: string;

  @Prop({ type: Date })
  completedAt?: Date;

  // Pushed back on every change; abandoned sign-ups disappear
  @Prop({ type: Date, required: true })
  expiresAt: Date;
}

export const OnboardingSchema = SchemaFactory.createForClass(Onboarding);
OnboardingSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'onboarding_ttl' });
// Codes sent to one shop line, across sign-ups
OnboardingSchema.index({ 'phoneCheck.phone': 1, 'phoneCheck.sentAt': -1 });
