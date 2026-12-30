/** Add-ons for takeaways (backend/src/addons). */

import { money } from './format';

export type AddonKey = 'quiet_day_alert' | 'ordering_website' | 'done_for_you' | 'social_post' | 'promo_video';
export type AddonKind = 'alert' | 'service' | 'enquiry';
export type AddonOrderStatus = 'pending_payment' | 'pending_approval' | 'scheduled' | 'sending' | 'new' | 'in_progress' | 'done' | 'cancelled';

export interface AddonPrice {
  amount: number;
  vat: number;
  total: number;
  inclusive: boolean;
}

export interface AddonProduct {
  key: AddonKey;
  kind: AddonKind;
  name: string;
  description: string;
  /** alert | one-off | month */
  per: string;
  price: AddonPrice;
  /** Posts and videos: working days until the first version, and the day that makes if it's ordered today */
  deliveryDays?: number;
  readyBy?: string;
  /** Posts and videos: this takeaway is testing it. Nothing is charged */
  test?: boolean;
}

/** A photo from the owner or a finished file from the team. The links open without signing in and last a day or two. */
export interface AddonFile {
  _id: string;
  kind: 'logo' | 'photo' | 'result';
  name: string;
  mime: string;
  size: number;
  /** From the team, with a finished file */
  note?: string;
  createdAt: string;
  url: string;
  downloadUrl: string;
}

/** What the order form for a post or video needs (GET /businesses/:id/addons/content). */
export interface ContentForm {
  products: AddonProduct[];
  offers: { _id: string; title: string; status: string; endsAt?: string }[];
  logoUrl?: string;
  verified: boolean;
  /** What the owner confirms about their photos */
  rights: string;
  maxPhotos: number;
}

/** One post or video order, as its owner sees it (GET /addon-orders/:id). */
export interface ContentOrder {
  _id: string;
  productKey: AddonKey;
  name: string;
  status: AddonOrderStatus;
  /** While in progress: a file waits for the owner, or for the changes they asked for */
  review?: 'waiting' | 'changes';
  test?: boolean;
  price: number;
  createdAt: string;
  dueAt?: string;
  offer: { _id: string; title: string } | null;
  brief?: string;
  cancelReason?: string;
  refundDueAt?: string;
  refundedAt?: string;
  resultUrl?: string;
  photos: AddonFile[];
  file: AddonFile | null;
  changeRequest?: { text: string; at: string };
  ownerApprovedAt?: string;
  /** Whether we may post it on our own social media; null until they answer */
  social: { question: string; allowed: boolean | null };
}

export interface AddonOrder {
  _id: string;
  productKey: AddonKey;
  kind: AddonKind;
  name: string;
  status: AddonOrderStatus;
  price: number;
  per: string;
  offerId?: { _id: string; title: string; displayLabel?: string } | null;
  brief?: string;
  contactPhone?: string;
  sendAt?: string;
  /** A postcode district; everyone nearby when empty */
  area?: string;
  /** Booked by a test takeaway: free, and only sent to its team and our staff */
  test?: boolean;
  startedAt?: string;
  audience?: number;
  sentPush: number;
  sentEmail: number;
  /** What an alert that went out led to */
  results?: { opened: number; orderClicks: number; callClicks: number };
  resultUrl?: string;
  review?: 'waiting' | 'changes';
  dueAt?: string;
  cancelReason?: string;
  refundDueAt?: string;
  refundedAt?: string;
  createdAt: string;
}

/** How many people an alert could reach; `reach` is null when it's too few to sell one. */
export interface AlertReach {
  enough: boolean;
  reach: number | null;
  /** The districts with enough people to pick on their own */
  areas: { area: string; reach: number }[];
  ownArea: string | null;
  minReach: number;
  radiusMiles: number;
}

export interface OrderingNeed {
  reason: 'no_link' | 'broken_link';
  url?: string;
}

export interface AddonsOverview {
  products: AddonProduct[];
  orders: AddonOrder[];
  offers: { _id: string; title: string; displayLabel?: string; endsAt?: string }[];
  alert: AlertReach & { perWeek: number; fromHour: number; untilHour: number; bookAheadDays: number; approval: boolean; test: boolean };
  ordering: OrderingNeed | null;
  business: { verified: boolean; live: boolean; address: string; phone?: string };
}

/** Social posts and promo videos: ordered on a page of their own, with photos, and checked by the owner. */
export const isContent = (key: AddonKey) => key === 'social_post' || key === 'promo_video';

export const priceLabel = (price: AddonPrice) => (price.inclusive ? `${money(price.total)} including VAT` : `${money(price.amount)}${price.vat ? ' + VAT' : ''}`);

export function addonStatus(order: Pick<AddonOrder, 'status' | 'review' | 'refundedAt' | 'refundDueAt'>, reader: 'owner' | 'staff' = 'owner'): { status: string; label: string } {
  switch (order.status) {
    case 'pending_payment':
      return { status: 'pending_payment', label: 'Not paid' };
    case 'pending_approval':
      return { status: 'pending', label: 'Waiting for approval' };
    case 'scheduled':
      return { status: 'scheduled', label: 'Scheduled' };
    case 'sending':
      return { status: 'scheduled', label: 'Going out' };
    case 'new':
      return { status: 'pending', label: 'Waiting to start' };
    case 'in_progress':
      if (order.review === 'waiting') return reader === 'owner' ? { status: 'pending', label: 'Ready to check' } : { status: 'scheduled', label: 'With the owner' };
      if (order.review === 'changes') return reader === 'owner' ? { status: 'scheduled', label: 'Making changes' } : { status: 'pending', label: 'Changes asked for' };
      return { status: 'scheduled', label: 'In progress' };
    case 'done':
      return { status: 'paid', label: 'Done' };
    default:
      return { status: 'cancelled', label: order.refundedAt ? 'Refunded' : order.refundDueAt ? 'Refund on its way' : 'Cancelled' };
  }
}
