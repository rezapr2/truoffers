import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { importPKCS8, SignJWT } from 'jose';
import { Model } from 'mongoose';
import { AppDevice, AppDeviceDocument } from '../schemas/app-device.schema';

/** The apps' notification channels (android/app/.../push/NotificationChannels.kt, android/business/.../push/Push.kt). */
export type AppPushChannel = 'nearby_offers' | 'followed_takeaways' | 'business_updates';

export interface AppPushMessage {
  title: string;
  body: string;
  channel: AppPushChannel;
  /** What the app opens when the notification is tapped, e.g. { type: 'offer', offerId, url }. Strings only (FCM data). */
  data: Record<string, string>;
  /** A later notification with the same tag replaces this one on the phone. */
  tag?: string;
}

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

/** FIREBASE_SERVICE_ACCOUNT holds the service account key file from the Firebase console, as JSON or base64 of it. */
export function parseServiceAccount(raw: string | undefined): ServiceAccount | null {
  const value = raw?.trim();
  if (!value) return null;
  const json = value.startsWith('{') ? value : Buffer.from(value, 'base64').toString('utf8');
  try {
    const parsed = JSON.parse(json) as Partial<ServiceAccount>;
    if (parsed.project_id && parsed.client_email && parsed.private_key) {
      return { project_id: parsed.project_id, client_email: parsed.client_email, private_key: parsed.private_key };
    }
  } catch {
    /* reported below */
  }
  return null;
}

const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const BRAND_GREEN = '#0F7048';
// Sends in flight at once, so a few thousand nearby alerts take seconds rather than minutes
const CONCURRENCY = 10;

type SendOutcome = 'sent' | 'gone' | 'failed';

/**
 * Push to the Android app through Firebase Cloud Messaging's HTTP v1 API. It signs in as the Firebase service account
 * (a JWT signed with its key, exchanged for an hour-long access token) instead of pulling in the firebase-admin SDK.
 * Without FIREBASE_SERVICE_ACCOUNT, app push is off and nothing is sent, like web push without VAPID keys.
 */
@Injectable()
export class FcmService {
  private readonly logger = new Logger(FcmService.name);
  private readonly account: ServiceAccount | null;
  private accessToken: { value: string; expiresAt: number } | null = null;
  private pendingToken: Promise<string> | null = null;

  /** Tests replace this; they never reach Google. */
  transport: (url: string, init: RequestInit) => Promise<Response> =
    process.env.NODE_ENV === 'test' ? () => Promise.reject(new Error('FCM is not called in tests')) : (url, init) => fetch(url, init);

  constructor(@InjectModel(AppDevice.name) private readonly devices: Model<AppDeviceDocument>) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    this.account = parseServiceAccount(raw);
    if (raw?.trim() && !this.account) {
      this.logger.error('App push is off: FIREBASE_SERVICE_ACCOUNT is not a Firebase service account key (JSON or base64 JSON)');
    }
  }

  get enabled(): boolean {
    return this.account !== null;
  }

  /**
   * Sends one message to each phone (by Firebase installation ID). Never throws. Phones FCM says are no longer
   * registered are deleted. Returns the IDs that were accepted.
   */
  async send(installationIds: string[], message: AppPushMessage | ((installationId: string) => AppPushMessage)): Promise<string[]> {
    if (!this.account || installationIds.length === 0) return [];
    const accepted: string[] = [];
    const queue = [...new Set(installationIds)];
    const worker = async () => {
      for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
        const outcome = await this.sendOne(id, typeof message === 'function' ? message(id) : message);
        if (outcome === 'sent') accepted.push(id);
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
    if (accepted.length) {
      await this.devices.updateMany({ installationId: { $in: accepted } }, { $set: { lastSentAt: new Date() } }).catch(() => undefined);
    }
    return accepted;
  }

  private async sendOne(installationId: string, message: AppPushMessage, retried = false): Promise<SendOutcome> {
    try {
      const accessToken = await this.getAccessToken();
      const res = await this.transport(`https://fcm.googleapis.com/v1/projects/${this.account!.project_id}/messages:send`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: this.payload(installationId, message) }),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) return 'sent';
      const body = (await res.json().catch(() => ({}))) as { error?: { status?: string; message?: string; details?: { errorCode?: string }[] } };
      const code = body.error?.details?.find((d) => d.errorCode)?.errorCode ?? body.error?.status ?? '';
      if (res.status === 401 && !retried) {
        // The access token was refused (revoked or clock skew): get a new one and try once more.
        this.accessToken = null;
        return this.sendOne(installationId, message, true);
      }
      // Only a registration problem removes the phone. A 400 about our own payload must never wipe every phone.
      const gone =
        code === 'UNREGISTERED' ||
        code === 'SENDER_ID_MISMATCH' ||
        (code === 'INVALID_ARGUMENT' && /registration token|installation id|\bfid\b/i.test(body.error?.message ?? ''));
      if (gone) {
        await this.devices.deleteOne({ installationId });
        return 'gone';
      }
      this.logger.warn(`App push failed (${res.status} ${code}): ${body.error?.message ?? 'no details'}`);
      return 'failed';
    } catch (err) {
      this.logger.warn(`App push failed: ${(err as Error).message}`);
      return 'failed';
    }
  }

  /**
   * The FCM v1 message, addressed by `fid` (the installation ID; `token` is deprecated). Notification + data: Android
   * shows it even when the app isn't running, and a tap opens the app with the data.
   */
  payload(installationId: string, message: AppPushMessage) {
    return {
      fid: installationId,
      notification: { title: message.title.slice(0, 120), body: message.body.slice(0, 240) },
      data: message.data,
      android: {
        priority: 'HIGH',
        ttl: '86400s',
        ...(message.tag ? { collapse_key: message.tag.slice(0, 64) } : {}),
        notification: {
          channel_id: message.channel,
          color: BRAND_GREEN,
          ...(message.tag ? { tag: message.tag.slice(0, 64) } : {}),
        },
      },
    };
  }

  private async getAccessToken(): Promise<string> {
    if (this.accessToken && this.accessToken.expiresAt > Date.now() + 60_000) return this.accessToken.value;
    // One sign-in at a time, however many sends are waiting
    this.pendingToken ??= this.fetchAccessToken().finally(() => {
      this.pendingToken = null;
    });
    return this.pendingToken;
  }

  private async fetchAccessToken(): Promise<string> {
    const account = this.account!;
    const key = await importPKCS8(account.private_key, 'RS256');
    const now = Math.floor(Date.now() / 1000);
    const assertion = await new SignJWT({ scope: SCOPE })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(account.client_email)
      .setSubject(account.client_email)
      .setAudience(TOKEN_URL)
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(key);
    const res = await this.transport(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string };
    if (!res.ok || !body.access_token) {
      throw new Error(`Firebase sign-in failed (${res.status}): ${body.error_description ?? 'no details'}`);
    }
    this.accessToken = { value: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
    return body.access_token;
  }
}
