'use client';

import { ApiError } from './api';

/** Business sign-up (/claim-your-business): what the API returns for a sign-up in progress. */
export type OnboardingStep = 'business' | 'phone' | 'account' | 'plan' | 'done';

export interface OnboardingView {
  step: OnboardingStep;
  business: {
    _id?: string;
    name: string;
    slug?: string;
    address?: string;
    town?: string;
    postcode?: string;
    verificationLevel?: number;
    hasOwner?: boolean;
    isNew: boolean;
  } | null;
  /** The takeaway is a verified Foodbell store: a code to the owner's number there finishes the verification. */
  foodbell: { storeName: string; phoneHint: string | null; canText: boolean } | null;
  /** Which number the last code went to. */
  codeTo: 'shop' | 'foodbell' | null;
  /** The takeaway on this sign-up has the verified badge. */
  verified: boolean;
  /** The owner's name and email from Foodbell, once the code to their number there was right. */
  prefill: { name: string; email: string } | null;
  phoneCheck: {
    phoneHint: string | null;
    /** False for a landline: many can't get texts, so the call comes first. */
    canText: boolean;
    channel?: 'sms' | 'call';
    sentAt?: string;
    expiresAt?: string;
    attemptsLeft: number;
    sendsLeft: number;
    passedAt?: string;
  };
  claimId?: string;
  planKey?: string;
  completedAt?: string;
}

export const FOODBELL_VERIFIED = 'Since you are already a verified Foodbell user, your verification is complete.';

/** The contact form, filled in for an owner who can't answer the phone number on the listing. */
export function claimHelpHref(takeaway?: { _id?: string; slug?: string; name: string; postcode?: string } | null): string {
  const params = new URLSearchParams({ topic: 'claim' });
  const name = [takeaway?.name, takeaway?.postcode].filter(Boolean).join(', ');
  if (name) params.set('takeaway', name);
  // Not for a takeaway being added: it has no listing yet
  if (takeaway?._id && takeaway.slug) {
    params.set('business', takeaway._id);
    params.set('listing', takeaway.slug);
  }
  return `/contact?${params}`;
}

/** The text with the code didn't go out, but a call to the same number can still work. */
export const shouldOfferCall = (err: unknown) => err instanceof ApiError && ['landline', 'text_failed'].includes(err.code ?? '');

export const ONBOARDING_STEPS: { key: Exclude<OnboardingStep, 'done'>; label: string }[] = [
  { key: 'business', label: 'Your takeaway' },
  { key: 'phone', label: 'Verify phone' },
  { key: 'account', label: 'Your account' },
  { key: 'plan', label: 'Choose a plan' },
];

// The sign-up's secret token, so leaving and coming back carries on where you were
const TOKEN_KEY = 'truoffers_onboarding';
// What was typed into "Add your takeaway", kept between visits
export const ADD_FORM_KEY = 'truoffers_onboarding_add';

export function savedToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function saveToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage unavailable: progress lasts for this visit only */
  }
}

export function readLocal<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeLocal(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}
