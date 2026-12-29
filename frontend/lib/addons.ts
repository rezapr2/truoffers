/** Add-ons for takeaways (backend/src/addons). */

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

export function addonStatus(order: Pick<AddonOrder, 'status' | 'refundedAt' | 'refundDueAt'>): { status: string; label: string } {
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
      return { status: 'scheduled', label: 'In progress' };
    case 'done':
      return { status: 'paid', label: 'Done' };
    default:
      return { status: 'cancelled', label: order.refundedAt ? 'Refunded' : order.refundDueAt ? 'Refund on its way' : 'Cancelled' };
  }
}
