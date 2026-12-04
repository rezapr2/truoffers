/**
 * Cookie and storage consent (UK GDPR / PECR). TruOffers sets no advertising or third-party tracking cookies.
 * The one optional item is analytics: a random visit id kept in this tab (sessionStorage) so a search, the offer
 * opened and the order click can be linked. It is only stored after "Accept". Without it, events are still
 * counted (the takeaways' Insights need the totals), but carry no id and nothing is stored on the device.
 * The choice itself is kept in localStorage, which is strictly necessary to remember it.
 */

export const CONSENT_EVENT = 'truoffers:consent';
const KEY = 'truoffers_consent';
// Bump when what's asked changes, so everyone is asked again
const VERSION = 1;

export interface Consent {
  analytics: boolean;
  at: number;
  v: number;
}

export function readConsent(): Consent | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Consent;
    return c.v === VERSION ? c : null;
  } catch {
    return null;
  }
}

export function analyticsAllowed(): boolean {
  return readConsent()?.analytics === true;
}

export function saveConsent(analytics: boolean) {
  const c: Consent = { analytics, at: Date.now(), v: VERSION };
  localStorage.setItem(KEY, JSON.stringify(c));
  if (!analytics) sessionStorage.removeItem('truoffers_sid');
  window.dispatchEvent(new CustomEvent(CONSENT_EVENT, { detail: c }));
}
