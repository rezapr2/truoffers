import { DateTime } from 'luxon';
import type { Offer } from '../schemas/offer.schema';
import { LONDON, londonWeekday } from '../scraper/extraction/london-time';

const HOUR = 3600_000;

/** Offers with this long or less to run count down on their card and join the site's "Flash deals". */
export const COUNTDOWN_HOURS = 24;
/** How many deals the "Flash deals" section shows: paid ones first, then offers about to end. */
export const FLASH_DEALS_SHOWN = 6;
/** An admin's boost puts an offer in "Flash deals" only this close to its end, so "before they end" is always true. */
export const FLASH_BOOST_DAYS = 7;

type EndingOffer = Pick<Offer, 'endsAt' | 'eligibleWeekdays' | 'dailyStartTime' | 'dailyEndTime'>;

/**
 * The last moment an offer can be used, or null when it has no end date. Usually its end date; earlier when it only
 * runs on some days or between some hours: a 17:00–21:00 offer whose last day is Friday stops at 21:00 on Friday, not
 * at midnight. Countdowns run to this. The site works it out the same way (frontend/lib/offer-display.ts).
 */
export function lastUsable(offer: EndingOffer): Date | null {
  if (!offer.endsAt) return null;
  const days = offer.eligibleWeekdays?.length ? offer.eligibleWeekdays : null;
  const { dailyStartTime: from, dailyEndTime: until } = offer;
  const hours = from && until && from < until ? { from, until } : null;
  if (!days && !hours) return offer.endsAt;
  const end = DateTime.fromJSDate(offer.endsAt, { zone: LONDON });
  for (let back = 0; back < 8; back++) {
    const day = end.startOf('day').minus({ days: back });
    if (days && !days.includes(londonWeekday(day.toJSDate()))) continue;
    const at = (hhmm: string) => day.set({ hour: Number(hhmm.slice(0, 2)), minute: Number(hhmm.slice(3, 5)) });
    const opens = hours ? at(hours.from) : day;
    const closes = hours ? at(hours.until) : day.endOf('day');
    const last = closes < end ? closes : end;
    if (last > opens) return last.toJSDate();
  }
  return offer.endsAt;
}

/** True in an offer's last 24 hours, while customers see it counting down. */
export function isCountingDown(offer: EndingOffer & Partial<Pick<Offer, 'startsAt'>>, now = new Date()): boolean {
  if (offer.startsAt && offer.startsAt > now) return false;
  const last = lastUsable(offer);
  return !!last && last > now && last.getTime() - now.getTime() <= COUNTDOWN_HOURS * HOUR;
}

/** True in the last days of an offer, when a boost can show it in "Flash deals". */
export function inFlashDays(offer: EndingOffer, now = new Date()): boolean {
  const last = lastUsable(offer);
  return !!last && last > now && last.getTime() - now.getTime() <= FLASH_BOOST_DAYS * 24 * HOUR;
}

/** Every redemption of a capped offer has gone. */
export const allClaimed = (offer: Partial<Pick<Offer, 'maxRedemptions' | 'redemptionCount'>>): boolean =>
  !!offer.maxRedemptions && (offer.redemptionCount ?? 0) >= offer.maxRedemptions;

/** Customers can still use it: not over, and not all claimed. */
export const stillOn = (offer: EndingOffer & Partial<Pick<Offer, 'maxRedemptions' | 'redemptionCount'>>, now = new Date()): boolean =>
  !allClaimed(offer) && (lastUsable(offer) ?? Infinity) > now;

/**
 * The "Flash deals" section: paid flash deals in the order they were booked, then offers in their last 24 hours, the
 * soonest to end first. Only the first are labelled Promoted here: those paid for, and those an admin boosted.
 */
export function flashDealsFrom<T extends EndingOffer & { _id: unknown; startsAt?: Date; maxRedemptions?: number; redemptionCount?: number }>(
  offers: T[],
  promotedIds: string[],
  now = new Date(),
): (T & { promoted: boolean })[] {
  const byId = new Map(offers.map((o) => [String(o._id), o]));
  const running = (o: T | undefined): o is T => !!o && stillOn(o, now);
  const promoted = promotedIds.map((id) => byId.get(id)).filter(running);
  const taken = new Set(promoted.map((o) => String(o._id)));
  const ending = offers
    .filter((o) => !taken.has(String(o._id)) && running(o) && isCountingDown(o, now))
    .sort((a, b) => lastUsable(a)!.getTime() - lastUsable(b)!.getTime());
  return [...promoted.map((o) => ({ ...o, promoted: true })), ...ending.map((o) => ({ ...o, promoted: false }))].slice(0, FLASH_DEALS_SHOWN);
}
