import { DateTime } from 'luxon';
import type { GeoPoint } from '../schemas/business.schema';
import { canonicalUkPostcode } from './business-identity';
import { geocodePostcode, OUTWARD_CODE } from './postcode.util';

/** The most paid alerts a customer gets in any 7 days, from all takeaways together, unless an admin changes it. */
export const DEFAULT_DEALS_PER_WEEK = 2;
/** The highest that limit can be set. */
export const MAX_DEALS_PER_WEEK = 7;

/** Paid alerts go out from 11:00 up to 21:00 UK time. */
export const DEALS_FROM_HOUR = 11;
export const DEALS_UNTIL_HOUR = 21;

export function inDealsHours(at: Date): boolean {
  const { hour } = DateTime.fromJSDate(at, { zone: 'Europe/London' });
  return hour >= DEALS_FROM_HOUR && hour < DEALS_UNTIL_HOUR;
}

/**
 * What a customer is asked before any paid alert. What they agreed to is kept word for word, so a change here must
 * never reword what earlier customers said yes to: they keep the text, and the weekly limit, they were shown.
 */
export function dealsQuestion(perWeek: number) {
  const question = 'Want alerts about deals near you?';
  const details = `Takeaways pay us to send these. You get at most ${perWeek} a week, by notification or email. Turn them off at any time.`;
  return { question, details, perWeek, wording: `${question} ${details}` };
}

/** What people were asked before the wording was kept (until December 2026). */
export const FIRST_DEALS_WORDING = 'Deals from takeaways near me. Takeaways pay us to send these. You get at most 2 a week, by notification or email.';

/** "LS6" from "LS6 1AA", "ls61aa" or "LS6". Null when it isn't a UK postcode. */
export function postcodeDistrict(postcode?: string | null): string | null {
  const full = canonicalUkPostcode(postcode);
  if (full) return full.split(' ')[0];
  const compact = (postcode ?? '').replace(/\s+/g, '').toUpperCase();
  return OUTWARD_CODE.test(compact) ? compact : null;
}

/**
 * Where a customer's "local deals" are measured from: their postcode, rounded to 2 decimal places (about 1 km), like
 * the app's phones. Null when the postcode can't be found.
 */
export async function localDealsPoint(postcode: string): Promise<GeoPoint | null> {
  const place = await geocodePostcode(canonicalUkPostcode(postcode) ?? postcode);
  if (!place) return null;
  const round = (degrees: number) => Math.round(degrees * 100) / 100;
  return { type: 'Point', coordinates: [round(place.lng), round(place.lat)] };
}
