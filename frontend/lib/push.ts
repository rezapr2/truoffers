import { api, getToken } from './api';
import { readConsent } from './consent';

/**
 * Web push on this device: "New offer from a takeaway you follow". The site only asks for permission after the
 * person follows a takeaway or says yes to deals near them (→ PushPrompt), never on page load. iPhones and iPads deliver web push from
 * iOS 16.4, and only to the app added to the Home Screen, so there the prompt explains how to add it first.
 */

export const FOLLOWED_EVENT = 'truoffers:followed';
export const DEALS_ON_EVENT = 'truoffers:deals-on';

/** Tell the page a follow just happened, so the push prompt can offer notifications. */
export function announceFollow(businessName?: string) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(FOLLOWED_EVENT, { detail: { businessName } }));
}

/** The same after a yes to alerts about deals nearby. */
export function announceDealsOn() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(DEALS_ON_EVENT));
}

export function pushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export function isIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  // iPadOS reports itself as a Mac with touch
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isInstalled(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** Safari on iOS can only take push once TruOffers is on the Home Screen. */
export function needsInstallForPush(): boolean {
  return isIos() && !isInstalled();
}

let keyPromise: Promise<string | null> | null = null;
/** The server's VAPID key; null when push is off on the server. */
export function vapidKey(): Promise<string | null> {
  keyPromise ??= api<{ publicKey: string | null }>('/push/public-key')
    .then((r) => r.publicKey)
    .catch(() => null);
  return keyPromise;
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function deviceLabel(): string {
  const ua = navigator.userAgent;
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) || isIos() ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Computer';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return `${os} · ${isInstalled() ? 'App' : browser}`;
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!pushSupported()) return null;
  return (await navigator.serviceWorker.getRegistration()) ?? navigator.serviceWorker.register('/sw.js');
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await registration();
  return reg ? reg.pushManager.getSubscription() : null;
}

async function save(sub: PushSubscription) {
  const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  await api('/push/subscriptions', { method: 'POST', body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys, device: deviceLabel() }) });
}

export type PushResult = 'on' | 'denied' | 'unsupported' | 'off-on-server';

/** Ask (from a tap), subscribe this device and register it with the account. */
export async function enablePush(): Promise<PushResult> {
  if (!pushSupported() || needsInstallForPush()) return 'unsupported';
  const key = await vapidKey();
  if (!key) return 'off-on-server';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return 'denied';
  const reg = await registration();
  if (!reg) return 'unsupported';
  await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) }));
  await save(sub);
  return 'on';
}

export async function disablePush() {
  const sub = await currentSubscription();
  if (!sub) return;
  await api('/push/subscriptions', { method: 'DELETE', body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
  await sub.unsubscribe();
}

/**
 * Once per session for a signed-in person who already allowed notifications: re-send this device's subscription,
 * so a browser that rotated it, or an account switch on a shared device, keeps getting the right alerts.
 */
export async function syncPush() {
  if (!pushSupported() || !getToken() || Notification.permission !== 'granted') return;
  if (sessionStorage.getItem('truoffers_push_synced')) return;
  const sub = await currentSubscription();
  if (!sub) return;
  await save(sub).catch(() => {});
  sessionStorage.setItem('truoffers_push_synced', '1');
}

/** Signing out: this device stops getting the account's alerts (the server drops it on the next send). */
export async function forgetDevicePush() {
  if (!pushSupported()) return;
  sessionStorage.removeItem('truoffers_push_synced');
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  await sub?.unsubscribe().catch(() => {});
}

const DISMISSED_KEY = 'truoffers_push_prompt_dismissed';
const ASK_AGAIN_MS = 30 * 24 * 60 * 60 * 1000;

export function dismissPushPrompt() {
  localStorage.setItem(DISMISSED_KEY, String(Date.now()));
}

/** Whether a follow, or a yes to deals nearby, should be followed by the "turn on notifications" prompt on this device. */
export async function pushPromptWillShow(): Promise<boolean> {
  // Not on top of the cookie banner (first visit): asked after a later yes instead
  if (typeof window === 'undefined' || readConsent() === null) return false;
  // On an iPhone in Safari the prompt explains adding to the Home Screen instead (push needs the installed app)
  if (!needsInstallForPush() && (!pushSupported() || Notification.permission !== 'default')) return false;
  const dismissed = Number(localStorage.getItem(DISMISSED_KEY) || 0);
  if (Date.now() - dismissed < ASK_AGAIN_MS) return false;
  return (await vapidKey()) !== null;
}
