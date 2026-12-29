'use client';

import { api } from './api';
import { rememberPostcode } from './location';

/** What a customer is asked before any paid alert (backend src/common/local-deals.ts). */
export interface DealsQuestion {
  question: string;
  details: string;
  perWeek: number;
  /** Sent back with a yes, so the account keeps exactly what the person was shown */
  wording: string;
}

export interface DealsYes {
  wording: string;
  postcode?: string;
}

/** A district is enough: "LS6 1AA" or "LS6". */
export const isPostcode = (value: string) => /^[A-Z]{1,2}\d[A-Z\d]?(\s*\d[A-Z]{2})?$/i.test(value.trim());

export async function turnOnDeals({ wording, postcode }: DealsYes) {
  await api('/users/me', { method: 'PATCH', body: JSON.stringify({ localDeals: true, localDealsWording: wording, postcode }) });
  // The place the site searches from follows the account's postcode, and the other way round
  if (postcode) rememberPostcode(postcode);
}

export const turnOffDeals = () => api('/users/me', { method: 'PATCH', body: JSON.stringify({ localDeals: false }) });

/**
 * A yes ticked while signing in or signing up, before there is an account to keep it on. PendingActions saves it once
 * the person is signed in on this browser, so nobody can say yes for someone else by typing their email.
 */
const KEY = 'truoffers_deals_yes';
// As long as the code in the email works
const FRESH_MS = 30 * 60_000;

export function rememberDealsYes(yes: DealsYes) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...yes, at: Date.now() }));
  } catch {
    /* storage unavailable: they can turn it on in their account */
  }
}

export function forgetDealsYes() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** The remembered yes, if still fresh; it is removed so it is saved once. */
export function takeDealsYes(): DealsYes | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    localStorage.removeItem(KEY);
    const { at, ...yes } = JSON.parse(raw) as DealsYes & { at: number };
    return Date.now() - at < FRESH_MS ? yes : null;
  } catch {
    return null;
  }
}
