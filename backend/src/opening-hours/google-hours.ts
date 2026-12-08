import { postcodesMatch } from '../hygiene/fhrs.service';
import { sameName, similarName } from '../hygiene/hygiene-match';
import { UK_POSTCODE_IN_TEXT } from '../common/business-identity';
import { CLOSED, DAYS, OPEN_ALL_DAY, parseDay, WeekHours } from './opening-hours';

interface GoogleTime {
  // 0 is Sunday. Google leaves out zeros in some responses.
  day?: number;
  hour?: number;
  minute?: number;
}

/** The parts of a Places API (New) place that opening hours need. */
export interface GooglePlace {
  displayName?: { text?: string };
  formattedAddress?: string;
  businessStatus?: string;
  regularOpeningHours?: { periods?: { open?: GoogleTime; close?: GoogleTime }[] };
}

const DAY_MINUTES = 24 * 60;
const WEEK_MINUTES = 7 * DAY_MINUTES;
const clock = (t: GoogleTime) => `${String(t.hour ?? 0).padStart(2, '0')}:${String(t.minute ?? 0).padStart(2, '0')}`;
const inWeek = (t: GoogleTime) => (t.day ?? 0) * DAY_MINUTES + (t.hour ?? 0) * 60 + (t.minute ?? 0);

/** The search's first result can be the shop next door: its hours count only with the same postcode and name. */
export function isSameTakeaway(place: GooglePlace, business: { name: string; postcode: string }): boolean {
  const postcode = UK_POSTCODE_IN_TEXT.exec(place.formattedAddress ?? '');
  const name = place.displayName?.text ?? '';
  return !!postcode && postcodesMatch(`${postcode[1]}${postcode[2]}`, business.postcode) && (sameName(business.name, name) || similarName(business.name, name));
}

/** Google's whole week: a day with no opening period is a closed day. Null when Google lists no usable hours. */
export function hoursFromGoogle(place: GooglePlace): WeekHours | null {
  if (place.businessStatus?.startsWith('CLOSED')) return null;
  const periods = place.regularOpeningHours?.periods ?? [];
  if (!periods.length) return null;
  const byDay = new Map<string, string[]>();
  for (const { open, close } of periods) {
    if (!open) return null;
    // Always open: one period that never closes
    if (!close) return periods.length === 1 ? Object.fromEntries(DAYS.map((day) => [day, OPEN_ALL_DAY])) : null;
    const length = (inWeek(close) - inWeek(open) + WEEK_MINUTES) % WEEK_MINUTES;
    if (length === 0 || length > DAY_MINUTES) return null;
    const day = DAYS[((open.day ?? 0) + 6) % 7];
    byDay.set(day, [...(byDay.get(day) ?? []), `${clock(open)}-${clock(close)}`]);
  }
  const week: WeekHours = {};
  for (const day of DAYS) {
    const hours = byDay.has(day) ? parseDay(byDay.get(day)!.join(', '), 'clock') : CLOSED;
    if (!hours) return null;
    week[day] = hours;
  }
  return week;
}
