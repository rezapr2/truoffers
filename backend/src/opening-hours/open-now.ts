import { DateTime } from 'luxon';
import type { Business } from '../schemas/business.schema';
import { LONDON } from '../scraper/extraction/london-time';
import { isBankHoliday } from './bank-holidays';
import { DAYS } from './opening-hours';

const MIDNIGHT = 24 * 60;

/** The parts of a listing that say when it is open. The postcode, or its district, tells which bank holidays it has. */
export type OpeningTimes = Partial<Pick<Business, 'openingHours' | 'holidayHours' | 'postcode' | 'postcodeArea'>>;

const toMinutes = (time: string) => {
  const [h, m] = time.split(/[:.]/).map(Number);
  return h * 60 + m;
};

/** A day's hours as listings store them → minutes past midnight, a close after midnight running on. None if closed or not known. */
function rangesOf(text: string | undefined): [number, number][] {
  if (!text || /closed/i.test(text)) return [];
  if (/24 ?hours/i.test(text)) return [[0, MIDNIGHT]];
  return [...text.matchAll(/(\d{1,2}[:.]\d{2})\s*[–—-]\s*(\d{1,2}[:.]\d{2})/g)].map(([, from, to]) => {
    const [open, close] = [toMinutes(from), toMinutes(to)];
    return [open, close <= open ? close + MIDNIGHT : close];
  });
}

/** The hours on a UK calendar day: its holiday hours when there are any. On a bank holiday the usual ones prove nothing. */
function hoursOn(listing: OpeningTimes, day: DateTime): { ranges: [number, number][]; sure: boolean } {
  const date = day.toISODate()!;
  const holiday = listing.holidayHours?.find((h) => h.date === date);
  if (holiday) return { ranges: rangesOf(holiday.hours), sure: true };
  return { ranges: rangesOf(listing.openingHours?.[DAYS[day.weekday - 1]]), sure: !isBankHoliday(date, listing.postcode ?? listing.postcodeArea) };
}

/**
 * Whether a listing's cards say "Open now" at this moment, worked out as the site does (`openStatus` in
 * frontend/lib/offer-display.ts), so what is listed first agrees with its label. Hours that aren't known are not open.
 */
export function isOpenNow(listing: OpeningTimes, now = new Date()): boolean {
  const uk = DateTime.fromJSDate(now, { zone: LONDON });
  const minutes = uk.hour * 60 + uk.minute;
  // Still open from last night (e.g. until 01:00)
  const lastNight = hoursOn(listing, uk.minus({ days: 1 }));
  if (lastNight.ranges.some(([, close]) => minutes < close - MIDNIGHT)) return lastNight.sure;
  const today = hoursOn(listing, uk);
  return today.sure && today.ranges.some(([open, close]) => minutes >= open && minutes < close);
}
