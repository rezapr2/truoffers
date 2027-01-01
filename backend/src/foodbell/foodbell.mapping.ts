import { createHash } from 'node:crypto';
import { DiscountType, RedemptionType } from '../common/enums';
import { offerItemOf, SELECTED_ITEMS } from '../common/offer-item';
import { CreateOfferDto, DISPLAY_LABEL_MAX } from '../offers/offers.dto';
import { parseDay } from '../opening-hours/opening-hours';

/** The snapshot Foodbell sends (services/truoffersSnapshot.js in its backend). */
export interface FoodbellDeal {
  id: string;
  title: string;
  description: string | null;
  kind: 'percent' | 'fixed' | 'free_delivery' | 'free_item' | 'bogof' | 'multi_buy' | 'custom';
  value: number;
  label: string;
  appliesTo: 'order' | 'selected_items';
  minOrder: number;
  code: string | null;
  delivery: boolean;
  collection: boolean;
  days: string[] | null;
  timeFrom: string | null;
  timeTo: string | null;
  startsAt: string | null;
  endsAt: string | null;
  newCustomersOnly: boolean;
  needsAccount: boolean;
  terms: string | null;
}

export interface FoodbellSnapshot {
  generatedAt: string;
  store: {
    id: string;
    name: string;
    description: string | null;
    address: string | null;
    town: string | null;
    postcode: string | null;
    phone: string | null;
    email: string | null;
    orderUrl: string | null;
    domain: string | null;
    logo: string | null;
    delivery: boolean;
    collection: boolean;
    openingHours: Record<string, string> | null;
    socialLinks: { facebook: string | null; instagram: string | null; x: string | null };
    // Whether Foodbell has checked who runs the store. Absent from older versions of its API.
    verified?: boolean;
  };
  menu: {
    categories: { id: string; name: string; description: string | null }[];
    items: { id: string; name: string; description: string | null; category: string | null; price: number; sizes: { label: string; price: number }[]; mealDeal: boolean; image: string | null; sortOrder: number }[];
  };
  deals: FoodbellDeal[];
  skipped: { id: string; title?: string; reason: string }[];
}

/** A store as Foodbell's lookup describes it (POST /partners/truoffers/lookup). */
export type FoodbellStore = Pick<FoodbellSnapshot['store'], 'id' | 'name' | 'description' | 'address' | 'town' | 'postcode' | 'phone' | 'email' | 'orderUrl' | 'domain' | 'delivery' | 'collection'> & {
  verified: boolean;
  // The owner's number Foodbell checked, which may be their own mobile rather than the shop line
  verificationPhone: string | null;
  // Who that is, to save them typing it again
  ownerName?: string | null;
  ownerEmail?: string | null;
};

const text = (value: unknown): string | null => (value === null || value === undefined || value === '' ? null : String(value));

/**
 * The store with its details as text, whatever they arrived as. Foodbell reads its settings as JSON, so a phone saved
 * as "441134960101" can come as a number.
 */
export function storeAsText(store: FoodbellSnapshot['store']): FoodbellSnapshot['store'] {
  return {
    ...store,
    name: text(store.name) ?? '',
    description: text(store.description),
    address: text(store.address),
    town: text(store.town),
    postcode: text(store.postcode),
    phone: text(store.phone),
    email: text(store.email),
  };
}

const DAY_NAMES: Record<string, string> = { mon: 'monday', tue: 'tuesday', wed: 'wednesday', thu: 'thursday', fri: 'friday', sat: 'saturday', sun: 'sunday' };
const pounds = (n: number) => (Number.isInteger(n) ? `£${n}` : `£${n.toFixed(2)}`);

/** Foodbell's { mon: "11:00-22:00" | "closed" } as the listing shows hours: { monday: "11:00–22:00" | "Closed" }. */
export function openingHoursFrom(hours: Record<string, string> | null | undefined): Record<string, string> | undefined {
  if (!hours) return undefined;
  const out: Record<string, string> = {};
  for (const [code, value] of Object.entries(hours)) {
    const day = DAY_NAMES[code];
    // A day that can't be read is left out, so it doesn't stop the rest of the profile syncing
    const parsed = typeof value === 'string' ? parseDay(value, 'clock') : null;
    if (day && parsed) out[day] = parsed;
  }
  return Object.keys(out).length ? out : undefined;
}

const KIND_TO_TYPE: Record<FoodbellDeal['kind'], DiscountType> = {
  percent: DiscountType.PERCENT,
  fixed: DiscountType.FIXED,
  free_delivery: DiscountType.FREE_DELIVERY,
  free_item: DiscountType.FREE_ITEM,
  bogof: DiscountType.BOGOF,
  multi_buy: DiscountType.MULTI_BUY,
  custom: DiscountType.CUSTOM,
};

/** The card label (DISPLAY_LABEL_MAX characters at most) for a deal. */
function cardLabel(deal: FoodbellDeal): string {
  switch (deal.kind) {
    case 'percent':
      return `${deal.value}% off`;
    case 'fixed':
      return `${pounds(deal.value)} off`;
    case 'free_delivery':
      return 'Free delivery';
    case 'free_item':
      return 'Free item';
    case 'bogof':
      return 'Buy 1 Get 1 Free';
    case 'multi_buy':
      return deal.value > 0 && deal.label.includes('%') ? `${deal.value}% off 2nd item` : `2nd item ${pounds(deal.value)}`;
    default:
      return deal.label.slice(0, DISPLAY_LABEL_MAX);
  }
}

/**
 * What the deal is on, for its search title, where its own title may not say: a discount Foodbell limits to some items,
 * and the second-item deals, which are what they are on. Otherwise it is read from the title, as for any offer.
 */
function itemOf(deal: FoodbellDeal, title: string): { item?: string } {
  const read = offerItemOf({ discountType: KIND_TO_TYPE[deal.kind] ?? DiscountType.CUSTOM, title });
  if (deal.kind === 'multi_buy') return { item: read ?? cardLabel(deal) };
  return deal.appliesTo === 'selected_items' && ['percent', 'fixed', 'bogof'].includes(deal.kind) ? { item: read ?? SELECTED_ITEMS } : {};
}

/** A Foodbell deal as the offer the owner would have typed into the offer editor. */
export function dealToOffer(deal: FoodbellDeal, orderUrl: string | null): CreateOfferDto {
  const title = (deal.title?.trim().length ?? 0) >= 4 ? deal.title.trim() : `${deal.label} at checkout`;
  return {
    title: title.slice(0, 120),
    description: deal.description?.slice(0, 600) || undefined,
    discountType: KIND_TO_TYPE[deal.kind] ?? DiscountType.CUSTOM,
    value: deal.value || 0,
    displayLabel: cardLabel(deal).slice(0, DISPLAY_LABEL_MAX),
    minOrder: deal.minOrder || 0,
    ...itemOf(deal, title),
    redemptionType: deal.code ? RedemptionType.CODE : RedemptionType.DIRECT_LINK,
    code: deal.code?.slice(0, 30) || undefined,
    redemptionUrl: orderUrl ?? undefined,
    terms: deal.terms?.slice(0, 600) || undefined,
    collection: deal.collection,
    delivery: deal.delivery,
    newCustomersOnly: deal.newCustomersOnly,
    startsAt: deal.startsAt ?? undefined,
    endsAt: deal.endsAt ?? undefined,
    eligibleWeekdays: deal.days?.length ? deal.days : undefined,
    dailyStartTime: deal.timeFrom && deal.timeTo ? deal.timeFrom : undefined,
    dailyEndTime: deal.timeFrom && deal.timeTo ? deal.timeTo : undefined,
  } as CreateOfferDto;
}

/** Fingerprint of what an offer was last synced from, so an unchanged deal isn't re-submitted. */
export function offerHash(dto: CreateOfferDto): string {
  return createHash('sha256').update(JSON.stringify(dto)).digest('hex').slice(0, 32);
}
