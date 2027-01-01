import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { GeoPoint } from './business.schema';

export type AppDeviceDocument = HydratedDocument<AppDevice>;

export const APP_DEVICE_PLATFORMS = ['android'] as const;
export type AppDevicePlatform = (typeof APP_DEVICE_PLATFORMS)[number];

/** The customers' app, or TruOffers Business for the people who run a takeaway. */
export const APP_DEVICE_APPS = ['customer', 'business'] as const;
export type AppDeviceApp = (typeof APP_DEVICE_APPS)[number];

/** Phones with the customers' app. Records from before there were two apps don't say which one they have. */
export const CUSTOMER_APP = { app: { $ne: 'business' } } as const;

/**
 * A phone with the TruOffers app that can receive push notifications (Firebase Cloud Messaging, addressed by the app's
 * Firebase installation ID: FCM moved from registration tokens to installation IDs in 2026). Visitors don't need
 * an account: the phone keeps its own area and preferences for "new offers near you". When someone signs in on it,
 * `userId` links it so "a takeaway you follow posted an offer" reaches it too; signing out unlinks it.
 *
 * TruOffers Business is a second app with its own record on the same phone: it gets what is in the owner's inbox
 * (NotificationsService), never customers' offer alerts, and it has no place or cuisines.
 *
 * Data minimisation: the position is the centre the visitor chose, rounded to about 1 km, and a phone not seen for
 * 90 days is deleted (AppDevicesService.forgetIdle).
 */
@Schema({ collection: 'app_devices', timestamps: true })
export class AppDevice {
  // The app's Firebase installation ID (FID). One per app install; it moves to whoever signs in on the phone.
  @Prop({ required: true, unique: true })
  installationId: string;

  @Prop({ type: String, enum: APP_DEVICE_PLATFORMS, default: 'android' })
  platform: AppDevicePlatform;

  @Prop({ type: String, enum: APP_DEVICE_APPS, default: 'customer' })
  app: AppDeviceApp;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', index: true })
  userId?: Types.ObjectId;

  // Where "near you" is measured from, rounded to 2 decimal places
  @Prop({ type: GeoPoint })
  location?: GeoPoint;

  // The postcode district, e.g. "LS6"
  @Prop()
  area?: string;

  @Prop({ default: 5, min: 1, max: 15 })
  radiusMiles: number;

  // Cuisines the visitor picked (category slugs, as sent) and the matching categories; empty means every cuisine
  @Prop({ type: [String], default: [] })
  cuisines: string[];

  @Prop({ type: [{ type: SchemaTypes.ObjectId, ref: 'Category' }], default: [] })
  categoryIds: Types.ObjectId[];

  // "New offers near you"
  @Prop({ default: true })
  nearbyAlerts: boolean;

  // "New offer from a takeaway you follow" (needs userId)
  @Prop({ default: true })
  followAlerts: boolean;

  @Prop()
  appVersion?: string;

  // A short label for the account page, e.g. "Pixel 9"
  @Prop()
  device?: string;

  // Nearby alerts sent on `nearbyDay` (UK date, YYYY-MM-DD), for the daily limit
  @Prop()
  nearbyDay?: string;

  @Prop({ default: 0 })
  nearbyCount: number;

  @Prop({ type: Date, default: () => new Date() })
  lastSeenAt: Date;

  @Prop({ type: Date })
  lastSentAt?: Date;
}

export const AppDeviceSchema = SchemaFactory.createForClass(AppDevice);
AppDeviceSchema.index({ location: '2dsphere' });
AppDeviceSchema.index({ lastSeenAt: 1 });
