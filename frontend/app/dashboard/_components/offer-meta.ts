import type { Offer } from '@/lib/types';
import { calendarDate, ukDayMonth } from '@/lib/dates';
import { priceText } from '@/lib/offer-display';
import type { RevisionValue } from '@/lib/scraper-types';

export const OFFER_TYPE_LABELS: Record<string, string> = {
  percent: '% off',
  fixed: '£ off',
  bogof: '2-for-1',
  free_item: 'Freebie',
  meal_deal: 'Meal deal',
  custom: 'Other',
  free_delivery: 'Free delivery',
  multi_buy: 'Multi-buy',
  collection_discount: 'Collection discount',
  delivery_discount: 'Delivery discount',
};

export const REDEEM_LABELS: Record<string, string> = {
  direct_link: 'Order link',
  code: 'Coupon code',
  phone: 'Call',
  show_in_store: 'Show in store',
};

export const WEEKDAY_LABELS: Record<string, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };

export const REJECT_REASON_LABELS: Record<string, string> = {
  misleading: 'Misleading or unclear',
  banned_content: 'Content we don’t allow',
  link_mismatch: 'Link isn’t your own ordering page',
  discount_too_high: 'Discount looks too high to be genuine',
  duplicate: 'Same offer already listed',
  other: 'Doesn’t meet our offer rules',
};

export const FLAG_LABELS: Record<string, string> = {
  banned_word: 'contains a word we check',
  discount_too_high: 'discount above our limit',
  link_domain_mismatch: 'link isn’t your website or a known ordering provider',
  free_item_unnamed: 'offer doesn’t say what is free',
  previously_rejected: 'deal was turned down before and has changed in Foodbell',
};

export function flagText(flag: string) {
  const [key, word] = flag.split(':');
  return `${FLAG_LABELS[key] ?? key}${word ? ` (“${word}”)` : ''}`;
}

/** The parts of an offer the import robot compares with its website. */
export const REVISION_FIELD_LABELS: Record<string, string> = {
  title: 'Title',
  discountType: 'Offer type',
  value: 'Discount',
  code: 'Promo code',
  minOrder: 'Minimum order',
  requiredSpend: 'Required spend',
  terms: 'Terms',
  applicableProducts: 'Products',
  freeItem: 'Free item',
  originalPrice: 'Original price',
  promotionalPrice: 'Promotional price',
  startsAt: 'Starts',
  endsAt: 'Ends',
  eligibleWeekdays: 'Days',
  dailyStartTime: 'From',
  dailyEndTime: 'Until',
  collection: 'Collection',
  delivery: 'Delivery',
  newCustomersOnly: 'New customers only',
};

/** One of those, as text. The rest of its offer says whether a discount is in percent. */
export function revisionText(field: string, values: Record<string, RevisionValue>): string {
  const value = values[field];
  if (value === null || value === undefined) return '—';
  if (Array.isArray(value)) return value.map((v) => (field === 'eligibleWeekdays' ? WEEKDAY_LABELS[v] ?? v : v)).join(', ');
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (field === 'discountType') return OFFER_TYPE_LABELS[String(value)] ?? String(value);
  if (field === 'startsAt' || field === 'endsAt') return calendarDate(String(value));
  if (['minOrder', 'requiredSpend', 'originalPrice', 'promotionalPrice'].includes(field)) return priceText(Number(value));
  if (field === 'value' && values.discountType === 'percent') return `${value}%`;
  if (field === 'value' && values.discountType === 'fixed') return priceText(Number(value));
  return String(value);
}

/** What an offer's item is, for each kind of deal: the field of the offer form its title is written from. */
export const ITEM_FIELD: Record<string, { label: string; hint: string; placeholder: string }> = {
  percent: { label: 'What is it off?', hint: 'Leave empty when it’s off the whole order.', placeholder: 'e.g. all pizzas' },
  fixed: { label: 'What is it off?', hint: 'Leave empty when it’s off the whole order.', placeholder: 'e.g. all pizzas' },
  bogof: { label: 'What is it on?', hint: 'Leave empty when it’s on everything.', placeholder: 'e.g. all burgers' },
  free_item: { label: 'What is free?', hint: 'Just the item, in a few words.', placeholder: 'e.g. garlic bread' },
  meal_deal: { label: 'What is it called?', hint: 'Leave empty for “Meal deal”.', placeholder: 'e.g. Family box' },
  multi_buy: { label: 'What is the deal?', hint: 'In a few words, without the price.', placeholder: 'e.g. Any 2 large pizzas' },
  custom: { label: 'What is the deal?', hint: 'In a few words, without the price.', placeholder: 'e.g. Any 2 large pizzas' },
  collection_discount: { label: 'What is it off?', hint: 'Leave empty when it’s off the whole order.', placeholder: 'e.g. all pizzas' },
  delivery_discount: { label: 'What is it off?', hint: 'Leave empty when it’s off the whole order.', placeholder: 'e.g. all pizzas' },
};
/** The API's limit */
export const ITEM_MAX = 60;

/** "Order link, ongoing", "Code TRUGARLIC, Tuesdays", "Show in store, starts Monday". */
export function offerSummary(offer: Offer): string {
  const how =
    offer.redemptionType === 'code' && offer.code ? `Code ${offer.code}` : REDEEM_LABELS[offer.redemptionType] ?? offer.redemptionType;
  const parts = [how];
  if (offer.eligibleWeekdays?.length && offer.eligibleWeekdays.length < 7) parts.push(offer.eligibleWeekdays.map((d) => WEEKDAY_LABELS[d] ?? d).join(', '));
  if (offer.dailyStartTime && offer.dailyEndTime) parts.push(`${offer.dailyStartTime}–${offer.dailyEndTime}`);
  if (offer.status === 'scheduled' && offer.startsAt) parts.push(`starts ${ukDayMonth(offer.startsAt, { weekday: 'long', day: 'numeric', month: 'short' })}`);
  else if (offer.endsAt) parts.push(`${offer.status === 'expired' ? 'ended' : 'ends'} ${ukDayMonth(offer.endsAt)}`);
  else parts.push('ongoing');
  return parts.join(', ');
}

/** Which ways of ordering an offer's own words mention: "first collection order" says collection only. */
export function channelsMentioned(...texts: string[]): { collection: boolean; delivery: boolean } {
  const text = texts.join(' ').toLowerCase();
  return {
    collection: /\bcollect(ion|ed|ing)?\b|\bpick[ -]?up\b|\btake[ -]?away only\b/.test(text),
    delivery: /\bdeliver(y|ies|ed)?\b/.test(text),
  };
}

/** Deal types that only make sense one way: free delivery is for delivery, a collection discount for collection. */
export const CHANNEL_FOR_TYPE: Record<string, { delivery: boolean; collection: boolean }> = {
  free_delivery: { delivery: true, collection: false },
  delivery_discount: { delivery: true, collection: false },
  collection_discount: { delivery: false, collection: true },
};
