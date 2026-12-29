import type { Business, Category, HolidayHours, Offer } from './types';
import { bankHoliday } from './bank-holidays';
import { endsLabel, endTime, ukDate, ukDateInputValue, ukDateTime, ukDayMonth } from './dates';
import { money } from './format';
import { offerPrice } from './offer-wording';

// Opening hours and offer days are UK times wherever the visitor is
const UK = 'Europe/London';
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
const SHORT: Record<string, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };
const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/** The UK day of the week (0 = Sunday) and minutes past midnight. */
function ukNow(now: Date): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: UK, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { day, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
};
export const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** "17:00–23:00", "12:00-14:00, 17:00-23:30", "Open 24 hours" or "Closed" → minute ranges (a close after midnight runs on). */
export function hourRanges(text: string | undefined): [number, number][] | null {
  if (!text?.trim()) return null;
  if (/closed/i.test(text)) return [];
  if (/24 ?hours/i.test(text)) return [[0, 24 * 60]];
  const found = [...text.matchAll(/(\d{1,2}[:.]\d{2})\s*[–—-]\s*(\d{1,2}[:.]\d{2})/g)].map(([, a, b]) => {
    const open = toMinutes(a.replace('.', ':'));
    let close = toMinutes(b.replace('.', ':'));
    if (close <= open) close += 24 * 60;
    return [open, close] as [number, number];
  });
  return found.length ? found : null;
}

/** The parts of a listing that say when it is open. The postcode, or its district, tells which bank holidays it has. */
export type OpeningTimes = Partial<Pick<Business, 'openingHours' | 'holidayHours' | 'postcode' | 'postcodeArea'>>;

/** A UK calendar day (YYYY-MM-DD) at noon, so its weekday and date are the same in every time zone. */
const noonOf = (date: string) => new Date(`${date}T12:00:00Z`);

/** The hours on a UK calendar day: its holiday hours when there are any, and otherwise its weekday's. */
function hoursOn(business: OpeningTimes, date: string): { ranges: [number, number][] | null; mayDiffer: boolean } {
  const holiday = business.holidayHours?.find((h) => h.date === date);
  if (holiday) return { ranges: hourRanges(holiday.hours), mayDiffer: false };
  return { ranges: hourRanges(business.openingHours?.[DAYS[noonOf(date).getUTCDay()]]), mayDiffer: !!bankHoliday(date, business.postcode ?? business.postcodeArea) };
}

const MAY_DIFFER = { open: false, label: 'Hours may differ today' };

/**
 * "Open now · closes 23:00", "Closed · opens 17:00" or "Closed", from the listing's opening hours; null when the
 * hours aren't known (better to say nothing than guess). On a bank holiday the usual hours prove nothing: unless the
 * listing has hours for that date, it is "Hours may differ today".
 */
export function openStatus(business: OpeningTimes, now = new Date()): { open: boolean; label: string } | null {
  const { minutes } = ukNow(now);
  const date = ukDateInputValue(now);
  const { ranges: today, mayDiffer } = hoursOn(business, date);
  const yesterday = hoursOn(business, new Date(noonOf(date).getTime() - 86_400_000).toISOString().slice(0, 10));
  // Still open from last night (e.g. until 01:00)
  const lateNight = (yesterday.ranges ?? []).find(([, close]) => close > 24 * 60 && minutes < close - 24 * 60);
  if (lateNight) return yesterday.mayDiffer ? MAY_DIFFER : { open: true, label: `Open now · closes ${hhmm(lateNight[1])}` };
  // Today's hours not listed: unknown, not closed
  if (today === null) return null;
  if (mayDiffer) return MAY_DIFFER;
  const current = today.find(([open, close]) => minutes >= open && minutes < close);
  if (current) return { open: true, label: current[1] - current[0] === 24 * 60 ? 'Open now · 24 hours' : `Open now · closes ${hhmm(current[1])}` };
  const later = today.find(([open]) => open > minutes);
  return { open: false, label: later ? `Closed · opens ${hhmm(later[0])}` : 'Closed' };
}

/** The listing's holiday hours from today on. */
export function holidayHoursFrom(business: OpeningTimes, now = new Date()): HolidayHours[] {
  const today = ukDateInputValue(now);
  return (business.holidayHours ?? []).filter((h) => h.date >= today);
}

/** "Fri 1 Jan", from YYYY-MM-DD. */
export const shortDay = (date: string) => ukDate(noonOf(date), { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');

/** "Mon–Wed", "Tue", "Mon, Wed, Fri", "Weekends", "Weekdays" ("" for every day). */
export function dayList(days: string[]): string {
  const sorted = WEEK.filter((d) => days.includes(d));
  if (sorted.length === 7) return '';
  if (sorted.join() === 'sat,sun') return 'Weekends';
  if (sorted.join() === 'mon,tue,wed,thu,fri') return 'Weekdays';
  const idx = sorted.map((d) => WEEK.indexOf(d));
  const consecutive = idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
  if (consecutive && sorted.length >= 3) return `${SHORT[sorted[0]]}–${SHORT[sorted[sorted.length - 1]]}`;
  return sorted.map((d) => SHORT[d]).join(', ');
}

type EndingOffer = Pick<Offer, 'startsAt' | 'endsAt' | 'eligibleWeekdays' | 'dailyStartTime' | 'dailyEndTime'>;

/**
 * The last moment the offer can be used, or null when it has no end date: its end, or earlier when it only runs on
 * some days or between some hours. Countdowns run to this. The API works it out the same way (common/offer-end.ts).
 */
export function lastUsable(offer: EndingOffer): Date | null {
  if (!offer.endsAt) return null;
  const end = new Date(offer.endsAt);
  const days = offer.eligibleWeekdays?.length ? offer.eligibleWeekdays : null;
  const { dailyStartTime: from, dailyEndTime: until } = offer;
  const hours = from && until && from < until ? { from, until } : null;
  if (!days && !hours) return end;
  const lastDay = ukDateInputValue(end);
  for (let back = 0; back < 8; back++) {
    // Noon, so stepping back whole days never crosses a clock change into another date
    const noon = new Date(new Date(`${lastDay}T12:00:00Z`).getTime() - back * 86_400_000);
    if (days && !days.includes(WEEK[(noon.getUTCDay() + 6) % 7])) continue;
    const day = noon.toISOString().slice(0, 10);
    const opens = ukDateTime(day, hours?.from ?? '00:00');
    const closes = hours ? ukDateTime(day, hours.until) : new Date(ukDateTime(day, '23:59').getTime() + 59_999);
    const last = closes < end ? closes : end;
    if (last > opens) return last;
  }
  return end;
}

const COUNTDOWN_MS = 24 * 3600_000;

/**
 * "Ends in 2h 15m", "Ends in 30m" or "Ended", once an offer has 24 hours or less to run; null before that, and for
 * one that hasn't started or has no end.
 */
export function timeLeft(offer: EndingOffer, now: Date): string | null {
  if (offer.startsAt && new Date(offer.startsAt) > now) return null;
  const last = lastUsable(offer);
  if (!last) return null;
  const ms = last.getTime() - now.getTime();
  if (ms > COUNTDOWN_MS) return null;
  if (ms <= 0) return 'Ended';
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'Ends in under a minute';
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  return `Ends in ${[h && `${h}h`, m && `${m}m`].filter(Boolean).join(' ')}`;
}

/**
 * When the offer can be used, in a few words: "Ends Sunday", "Mon–Wed only", "17:00–21:00 only",
 * "Starts 3 Dec", "First 50 customers". Null when it's simply on every day (no "Ongoing offer" filler).
 * `left` (timeLeft) replaces the end date and comes first, where a narrow card can't cut it off.
 */
export function offerTiming(
  offer: Pick<Offer, 'startsAt' | 'endsAt' | 'eligibleWeekdays' | 'dailyStartTime' | 'dailyEndTime' | 'maxRedemptions'>,
  now = new Date(),
  left: string | null = null,
): string | null {
  const bits: string[] = left ? [left] : [];
  if (offer.startsAt && new Date(offer.startsAt) > now) bits.push(`Starts ${ukDayMonth(offer.startsAt, undefined, now)}`);
  const days = offer.eligibleWeekdays?.length ? dayList(offer.eligibleWeekdays) : '';
  const times = offer.dailyStartTime && offer.dailyEndTime ? `${offer.dailyStartTime}–${offer.dailyEndTime}` : '';
  if (days || times) bits.push(`${[days, times].filter(Boolean).join(', ')} only`);
  if (offer.endsAt) {
    if (!left) bits.push(endsLabel(offer.endsAt, now));
  } else if (offer.maxRedemptions > 0) bits.push(`First ${offer.maxRedemptions} customers`);
  return bits.length ? bits.join(' · ') : null;
}

export interface OfferTerm {
  key: 'starts' | 'days' | 'times' | 'ends' | 'for' | 'minOrder' | 'maxDiscount' | 'who' | 'limit';
  label: string;
  value: string;
}

type TermedOffer = Pick<
  Offer,
  'startsAt' | 'endsAt' | 'eligibleWeekdays' | 'dailyStartTime' | 'dailyEndTime' | 'collection' | 'delivery' | 'minOrder' | 'maxDiscount' | 'newCustomersOnly' | 'maxRedemptions'
>;

/**
 * The offer's key terms, in the order they are shown. Its own page and its card on the takeaway's profile both list
 * these, so the two always say the same. "No end date" is said, not left out: customers look for one.
 */
export function offerTerms(offer: TermedOffer, now = new Date()): OfferTerm[] {
  const { startsAt, endsAt, collection, delivery, maxDiscount } = offer;
  const day = (value: string) => ukDate(value, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
  const orderTypes = collection && delivery ? 'Collection & Delivery' : collection ? 'Collection only' : delivery ? 'Delivery only' : '';
  const terms: (OfferTerm | false)[] = [
    !!startsAt && new Date(startsAt) > now && { key: 'starts', label: 'Starts', value: day(startsAt) },
    { key: 'days', label: 'Days', value: dayList(offer.eligibleWeekdays ?? []) || 'Every day' },
    { key: 'times', label: 'Times', value: offer.dailyStartTime && offer.dailyEndTime ? `${offer.dailyStartTime}–${offer.dailyEndTime}` : 'Any time they’re open' },
    { key: 'ends', label: 'Ends', value: endsAt ? [day(endsAt), endTime(endsAt)].filter(Boolean).join(', ') : 'No end date' },
    !!orderTypes && { key: 'for', label: 'For', value: orderTypes },
    offer.minOrder > 0 && { key: 'minOrder', label: 'Min order', value: priceText(offer.minOrder) },
    !!maxDiscount && maxDiscount > 0 && { key: 'maxDiscount', label: 'Max discount', value: `Up to ${priceText(maxDiscount)} off` },
    !!offer.newCustomersOnly && { key: 'who', label: 'Who', value: 'New customers only' },
    offer.maxRedemptions > 0 && { key: 'limit', label: 'Limit', value: `First ${offer.maxRedemptions} customers` },
  ];
  return terms.filter((term) => !!term);
}

/**
 * The offer's written terms, whole, or null when all they say is already in its key terms: an imported offer's are
 * often just "New customers only. Up to £25 off".
 */
export function writtenTerms(offer: TermedOffer & Pick<Offer, 'terms'>): string | null {
  const text = offer.terms?.trim();
  if (!text) return null;
  const plain = (words: string) => words.toLowerCase().replace(/[\s.]+$/, '').trim();
  const listed = new Set(offerTerms(offer).map((term) => plain(term.value)));
  return text.split(/\.\s+/).every((sentence) => listed.has(plain(sentence))) ? null : text;
}

export const distanceLabel = (miles: number | null | undefined) =>
  miles == null ? null : miles < 0.1 ? 'Under 0.1 mi' : `${miles < 10 ? miles.toFixed(1) : Math.round(miles)} mi`;

/** A real photo for the card: the offer's own, else the takeaway's cover or first photo. */
export function offerPhoto(offer: Pick<Offer, 'imageUrl'>, business: Partial<Business>): string | null {
  return offer.imageUrl || business.coverUrl || business.photos?.[0] || null;
}

/** The takeaway's main cuisine, for the illustrated fallback when there's no photo. */
export function mainCuisine(business: Partial<Business>): Pick<Category, 'name' | 'slug' | 'emoji'> | null {
  const cats = business.categories;
  if (!Array.isArray(cats) || cats.length === 0 || typeof cats[0] !== 'object') return null;
  return cats[0] as Category;
}

/** The longest badge text (the API's limit) */
export const DISPLAY_LABEL_MAX = 40;

/** Badge text longer than this is set smaller, so a long one still fits the card. */
export const isLongLabel = (label: string | undefined) => (label?.length ?? 0) > 20;

export { offerPrice };

/** "£12.99", "£15". */
export const priceText = (price: number) => money(price, { pence: false });

/** A price as a form field starts with it: "12.50", "15". */
export const priceInput = (price: number | undefined) => (price === undefined ? '' : Number.isInteger(price) ? String(price) : price.toFixed(2));

/** The price to show beside the badge, unless the badge already says it ("Deal £12.99"). */
export function shownPrice(offer: Pick<Offer, 'promotionalPrice' | 'discountType' | 'value' | 'displayLabel'>): number | undefined {
  const price = offerPrice(offer);
  if (price === undefined) return undefined;
  const inBadge = [...(offer.displayLabel ?? '').matchAll(/£\s?(\d+(?:\.\d{1,2})?)/g)].some(([, n]) => Math.abs(Number(n) - price) < 0.005);
  return inBadge ? undefined : price;
}

export function offerBusiness(offer: Offer): Partial<Business> & { distanceMiles?: number | null } {
  if (offer.business) return offer.business;
  if (typeof offer.businessId === 'object') return offer.businessId as Partial<Business>;
  return {};
}

/**
 * Roughly how generous an offer is, for "Biggest discount" (the same scale as the search API's sort): a percentage as
 * itself, £ off against the minimum order (or a £20 order), a second item free as half off, freebies less.
 */
export function discountScore(offer: Pick<Offer, 'discountType' | 'value' | 'minOrder'>): number {
  const value = offer.value ?? 0;
  switch (offer.discountType) {
    case 'percent':
    case 'collection_discount':
    case 'delivery_discount':
      return value <= 100 ? value : 0;
    case 'fixed':
      return Math.min(60, (value / Math.max(offer.minOrder || 20, 1)) * 100);
    case 'bogof':
    case 'multi_buy':
      return 50;
    case 'meal_deal':
    case 'free_item':
      return 20;
    case 'free_delivery':
      return 10;
    default:
      return 0;
  }
}

const LONG_DAY: Record<string, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };

/**
 * Can the offer be used right now? "Valid now until 21:00", "Valid today from 17:00", "Not valid today · available on
 * Monday", "Starts 3 Dec", "This offer has ended". `tone` colours it: now, later, or not at all.
 */
export function validityNow(
  offer: Pick<Offer, 'startsAt' | 'endsAt' | 'eligibleWeekdays' | 'dailyStartTime' | 'dailyEndTime' | 'maxRedemptions' | 'redemptionCount'>,
  now = new Date(),
): { tone: 'now' | 'later' | 'off'; label: string } {
  const last = lastUsable(offer);
  if (last && last <= now) return { tone: 'off', label: 'This offer has ended' };
  if (offer.maxRedemptions > 0 && (offer.redemptionCount ?? 0) >= offer.maxRedemptions) return { tone: 'off', label: 'All claimed' };
  if (offer.startsAt && new Date(offer.startsAt) > now) return { tone: 'later', label: `Starts ${ukDate(offer.startsAt, { weekday: 'long', day: 'numeric', month: 'short' })}` };

  const { day, minutes } = ukNow(now);
  const days = offer.eligibleWeekdays?.length ? offer.eligibleWeekdays : WEEK;
  const today = WEEK[(day + 6) % 7];
  // The next valid day after today: "tomorrow" or its name
  const nextDay = () => {
    for (let i = 1; i <= 7; i++) {
      const d = WEEK[(day + 6 + i) % 7];
      if (days.includes(d)) return i === 1 ? 'tomorrow' : `on ${LONG_DAY[d]}`;
    }
    return null;
  };
  const start = offer.dailyStartTime ? toMinutes(offer.dailyStartTime) : null;
  const end = offer.dailyEndTime ? toMinutes(offer.dailyEndTime) : null;
  const endsToday = offer.endsAt && ukDate(offer.endsAt) === ukDate(now);
  // It stops part-way through today
  const stopsAt = endsToday ? endTime(offer.endsAt!) : null;

  if (!days.includes(today)) {
    const next = nextDay();
    return { tone: 'later', label: next ? `Not valid today · available ${next}` : 'Not valid today' };
  }
  if (start != null && end != null) {
    if (minutes < start) return { tone: 'later', label: `Valid today from ${offer.dailyStartTime}` };
    if (minutes >= end) {
      const next = endsToday ? null : nextDay();
      return { tone: 'later', label: next ? `Finished for today · back ${next} at ${offer.dailyStartTime}` : 'Finished for today' };
    }
    return { tone: 'now', label: `Valid now until ${stopsAt && toMinutes(stopsAt) < end ? stopsAt : offer.dailyEndTime}` };
  }
  return { tone: 'now', label: stopsAt ? `Valid now until ${stopsAt}` : endsToday ? 'Valid now · last day today' : 'Valid now' };
}

/** Today's weekday in the UK, as the opening-hours key ("monday"). */
export function ukWeekday(now = new Date()): string {
  return DAYS[ukNow(now).day];
}

/** "Delivery within 3 mi", "Delivers to LS1, LS6", or plain "Delivery". */
export function deliveryLabel(business: Pick<Business, 'deliveryRadiusMiles' | 'deliveryAreas'>): string {
  if (business.deliveryAreas?.length) return `Delivers to ${business.deliveryAreas.join(', ')}`;
  if (business.deliveryRadiusMiles) return `Delivery within ${business.deliveryRadiusMiles} mi`;
  return 'Delivery';
}
