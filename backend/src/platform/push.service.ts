import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import * as webpush from 'web-push';
import { PushSubscription, PushSubscriptionDocument } from '../schemas/push-subscription.schema';

export interface PushMessage {
  title: string;
  body: string;
  /** Relative link opened when the notification is tapped. */
  url: string;
  /** Notifications with the same tag replace each other on the device. */
  tag?: string;
}

/**
 * Web push (the installable app's and the browser's notifications) with VAPID keys from VAPID_PUBLIC_KEY and
 * VAPID_PRIVATE_KEY. Without them push is off: the public key comes back null and the site never asks.
 * Generate a pair with `npx web-push generate-vapid-keys`. iOS delivers these from iOS 16.4 to home-screen apps.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private readonly publicKey = process.env.VAPID_PUBLIC_KEY?.trim() || null;
  private readonly ready: boolean;

  constructor(@InjectModel(PushSubscription.name) private readonly subs: Model<PushSubscriptionDocument>) {
    const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
    let ready = false;
    if (this.publicKey && privateKey) {
      try {
        webpush.setVapidDetails(process.env.VAPID_SUBJECT?.trim() || 'mailto:support@truoffers.co.uk', this.publicKey, privateKey);
        ready = true;
      } catch (err) {
        this.logger.error(`Web push is off: the VAPID keys were refused (${(err as Error).message})`);
      }
    }
    this.ready = ready;
  }

  /** The application server key the browser subscribes with, or null when push is off. */
  vapidPublicKey(): string | null {
    return this.ready ? this.publicKey : null;
  }

  async subscribe(userId: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }, device?: string) {
    await this.subs.updateOne(
      { endpoint: sub.endpoint },
      { $set: { userId: new Types.ObjectId(userId), p256dh: sub.keys.p256dh, auth: sub.keys.auth, device } },
      { upsert: true },
    );
    return { subscribed: true };
  }

  async unsubscribe(userId: string, endpoint: string) {
    await this.subs.deleteOne({ endpoint, userId: new Types.ObjectId(userId) });
    return { subscribed: false };
  }

  /** Account erasure: every device stops receiving. */
  async forgetUser(userId: Types.ObjectId) {
    await this.subs.deleteMany({ userId });
  }

  async devices(userId: string) {
    return this.subs.find({ userId: new Types.ObjectId(userId) }).select('device createdAt lastSentAt').lean();
  }

  /** Users (of those given) with at least one device subscribed. */
  async usersWithDevices(userIds: Types.ObjectId[]): Promise<Set<string>> {
    if (!this.ready || userIds.length === 0) return new Set();
    const ids = await this.subs.distinct('userId', { userId: { $in: userIds } });
    return new Set(ids.map(String));
  }

  /** Sends to every device of the user. Never throws; drops subscriptions the push service says are gone. */
  async sendToUser(userId: string | Types.ObjectId, message: PushMessage): Promise<number> {
    if (!this.ready || process.env.NODE_ENV === 'test') return 0;
    const subs = await this.subs.find({ userId: new Types.ObjectId(String(userId)) }).lean();
    let sent = 0;
    const payload = JSON.stringify(message);
    for (const s of subs) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
          TTL: 60 * 60 * 24,
          urgency: 'normal',
          topic: message.tag?.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || undefined,
        });
        sent += 1;
        await this.subs.updateOne({ _id: s._id }, { $set: { lastSentAt: new Date() } });
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await this.subs.deleteOne({ _id: s._id });
        } else {
          this.logger.warn(`Push to ${s.endpoint.slice(0, 40)}… failed: ${status ?? (err as Error).message}`);
        }
      }
    }
    return sent;
  }
}
