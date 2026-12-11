import type { Business, Category, Offer } from './types';
import { endsLabel, ukDate, ukDayMonth } from './dates';
import { money } from './format';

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

/**
 * "Open now · closes 23:00", "Closed · opens 17:00" or "Closed", from the listing's opening hours; null when the
 * hours aren't known (better to say nothing than guess).
 */
export function openStatus(hours: Business['openingHours'] | undefined, now = new Date()): { open: boolean; label: string } | null {
  if (!hours) return null;
  const { day, minutes } = ukNow(now);
  const today = hourRanges(hours[DAYS[day]]);
  const yesterday = hourRanges(hours[DAYS[(day + 6) % 7]]);
  if (today === null && yesterday === null) return null;
  // Still open from last night (e.g. until 01:00)
  const lateNight = (yesterday ?? []).find(([, close]) => close > 24 * 60 && minutes < close - 24 * 60);
  if (lateNight) return { open: true, label: `Open now · closes ${hhmm(lateNight[1])}` };
  // Today's hours not listed: unknown, not closed
  if (today === null) return null;
  const current = today.find(([open, close]) => minutes >= open && minutes < close);
  if (current) return { open: true, label: current[1] - current[0] === 24 * 60 ? 'Open now · 24 hours' : `Open now · closes ${hhmm(current[1])}` };
  const later = today.find(([open]) => open > minutes);
  return { open: false, label: later ? `Closed · opens ${hhmm(later[0])}` : 'Closed' };
}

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

/**
 * When the offer can be used, in a few words: "Ends Sunday", "Mon–Wed only", "17:00–21:00 only",
 * "Starts 3 Dec", "First 50 customers". Null when it's simply on every day (no "Ongoing offer" filler).
 */
export function offerTiming(offer: Pick<Offer, 'startsAt' | 'endsAt' | 'eligibleWeekdays' | 'dailyStartTime' | 'dailyEndTime' | 'maxRedemptions'>, now = new Date()): string | null {
  const bits: string[] = [];
  if (offer.startsAt && new Date(offer.startsAt) > now) bits.push(`Starts ${ukDayMonth(offer.startsAt, undefined, now)}`);
  const days = offer.eligibleWeekdays?.length ? dayList(offer.eligibleWeekdays) : '';
  const times = offer.dailyStartTime && offer.dailyEndTime ? `${offer.dailyStartTime}–${offer.dailyEndTime}` : '';
  if (days || times) bits.push(`${[days, times].filter(Boolean).join(', ')} only`);
  if (offer.endsAt) bits.push(endsLabel(offer.endsAt, now));
  else if (offer.maxRedemptions > 0) bits.push(`First ${offer.maxRedemptions} customers`);
  return bits.length ? bits.join(' · ') : null;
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

/**
 * What the deal costs, when it has a price: a £12.99 meal deal. The import robot, the offer editor and the admin
 * panel keep it in promotionalPrice; a meal deal saved before then has it as its value.
 */
export function offerPrice(offer: Pick<Offer, 'promotionalPrice' | 'discountType' | 'value'>): number | undefined {
  if (offer.promotionalPrice && offer.promotionalPrice > 0) return offer.promotionalPrice;
  return offer.discountType === 'meal_deal' && offer.value > 0 ? offer.value : undefined;
}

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
  if (offer.endsAt && new Date(offer.endsAt) <= now) return { tone: 'off', label: 'This offer has ended' };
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
    return { tone: 'now', label: `Valid now until ${offer.dailyEndTime}` };
  }
  return { tone: 'now', label: endsToday ? 'Valid now · last day today' : 'Valid now' };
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
