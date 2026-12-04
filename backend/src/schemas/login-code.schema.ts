import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type LoginCodeDocument = HydratedDocument<LoginCode>;

/**
 * A pending passwordless customer sign-in: the 6-digit code and the one-tap link from the same email.
 * Kept apart from users so nobody gets an account until they prove they can read the mailbox.
 * One per email (a new request replaces the old one); both expire together and work once.
 */
@Schema({ timestamps: { createdAt: true, updatedAt: false } })
export class LoginCode {
  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  email: string;

  @Prop({ required: true })
  codeHash: string;

  @Prop({ required: true, index: true })
  linkTokenHash: string;

  // "Email me offers and news", ticked when the code was asked for; applied when it is used
  @Prop({ default: false })
  marketingEmails: boolean;

  // Wrong codes entered; the entry is spent after a few
  @Prop({ default: 0 })
  attempts: number;

  @Prop({ type: Date, required: true })
  sentAt: Date;

  @Prop({ type: Date, required: true })
  expiresAt: Date;
}

export const LoginCodeSchema = SchemaFactory.createForClass(LoginCode);
LoginCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'login_code_ttl' });
