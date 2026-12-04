import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type PushSubscriptionDocument = HydratedDocument<PushSubscription>;

/**
 * One browser or installed app that agreed to web push notifications (W3C Push API). A person has one per device.
 * Removed when they turn notifications off there, or when the push service says it has gone (404/410).
 */
@Schema({ collection: 'push_subscriptions', timestamps: true })
export class PushSubscription {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true, index: true })
  userId: Types.ObjectId;

  // The push service's URL for this device; unique across users (a device signed in to another account moves over)
  @Prop({ required: true, unique: true })
  endpoint: string;

  @Prop({ required: true })
  p256dh: string;

  @Prop({ required: true })
  auth: string;

  // A short device label for the account page, e.g. "iPhone · Safari"
  @Prop()
  device?: string;

  @Prop({ type: Date })
  lastSentAt?: Date;
}

export const PushSubscriptionSchema = SchemaFactory.createForClass(PushSubscription);
