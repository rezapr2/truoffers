/** Add-ons for takeaways (backend/src/addons). */

import { money } from './format';
import type { Business, Offer } from './types';

export type AddonKey = 'quiet_day_alert' | 'ordering_website' | 'done_for_you' | 'social_post' | 'promo_video';
export type AddonKind = 'alert' | 'service' | 'enquiry';
export type AddonOrderStatus = 'pending_payment' | 'pending_approval' | 'scheduled' | 'sending' | 'new' | 'waiting_for_owner' | 'in_progress' | 'ready_to_check' | 'done' | 'cancelled';

/** Work that isn't finished, whoever has to do the next thing. */
export const OPEN_WORK: AddonOrderStatus[] = ['new', 'waiting_for_owner', 'in_progress', 'ready_to_check'];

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
  /** Services: this takeaway is testing it. Nothing is charged */
  test?: boolean;
}

/** A photo from the owner or a finished file from the team. The links open without signing in and last a day or two. */
export interface AddonFile {
  _id: string;
  kind: 'logo' | 'photo' | 'menu' | 'result';
  name: string;
  mime: string;
  size: number;
  /** From the team, with a finished file */
  note?: string;
  /** Setups: the copy a page can show, once the team has used it */
  publicUrl?: string;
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

/** What the team asked and the owner answered. */
export interface OrderMessage {
  from: 'team' | 'owner';
  text: string;
  at: string;
}

/** What the owner sent that the team hasn't acted on yet. */
export type OwnerSent = 'reply' | 'changes' | 'approval';

/** One order for our team's work, as its owner sees it (GET /addon-orders/:id). */
interface OrderDetail {
  _id: string;
  productKey: AddonKey;
  name: string;
  status: AddonOrderStatus;
  ownerSent?: OwnerSent;
  messages: OrderMessage[];
  test?: boolean;
  price: number;
  createdAt: string;
  brief?: string;
  cancelReason?: string;
  refundDueAt?: string;
  refundedAt?: string;
  /** From before orders ended in a file or a page */
  resultUrl?: string;
  ownerApprovedAt?: string;
}

export interface ContentOrder extends OrderDetail {
  dueAt?: string;
  offer: { _id: string; title: string } | null;
  photos: AddonFile[];
  file: AddonFile | null;
  changeRequest?: { text: string; at: string };
  /** Whether we may post it on our own social media; null until they answer */
  social: { question: string; allowed: boolean | null };
}

export interface DraftDish {
  _id?: string;
  section: string;
  name: string;
  description?: string;
  price: number;
}

/** What the team wrote for a page: only what is different from now. The dishes are added to those already there. */
export type PageDraft = Partial<Pick<Business, 'description' | 'openingHours' | 'logoUrl' | 'coverUrl' | 'photos' | 'menuPdfUrl'>> & { menu?: DraftDish[] };

export interface SetupOrder extends OrderDetail {
  business: { name: string; slug: string };
  contactPhone?: string;
  offersWanted?: string;
  menuUrl?: string;
  deliveryAddress?: string;
  files: AddonFile[];
  /** When it was last sent to be checked: they approve that version */
  readyAt?: string;
  posterSentAt?: string;
  posterScans: number;
  /** Only while it waits for them */
  page?: PageDraft;
  /** `notLive`: why an approved offer isn't on the site */
  offers: (Offer & { notLive?: string })[];
}
export type ServiceOrder = ContentOrder | SetupOrder;

export type SetupGap = 'photos' | 'menu' | 'hours' | 'description' | 'offers';

/** The done-for-you setup for one takeaway (GET /businesses/:id/addons/setup). */
export interface SetupForm {
  /** Null while it isn't on sale to them */
  product: AddonProduct | null;
  missing: SetupGap[];
  /** The one we're working on */
  order: { _id: string; status: AddonOrderStatus } | null;
  verified: boolean;
  address: string;
  phone?: string;
  maxPhotos: number;
  maxMenus: number;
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
  ownerSent?: OwnerSent;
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

/** Where in the dashboard an owner is shown Foodbell. */
export type FoodbellPlace = 'home' | 'profile' | 'offer_posted' | 'addons';
export type FoodbellReason = 'no_link' | 'broken' | 'invalid' | 'mismatch';

/** Foodbell for a takeaway customers can't order from online (GET /businesses/:id/addons/foodbell). */
export interface FoodbellOffer {
  reason: FoodbellReason;
  /** The order link that has the problem */
  url?: string;
  name: string;
  description: string;
  per: string;
  price: AddonPrice;
  /** The setup fee and the trial, in words */
  setupTerms?: string;
  /** What the owner ticks on the form */
  agreement: string;
  /** False for 30 days after "Not now", or after we finished with their last request */
  card: boolean;
  /** This takeaway is trying it out while it's off sale */
  test: boolean;
}

/** What the owner checked and agreed to, for staff. */
export interface FoodbellLead {
  takeaway: string;
  /** Gone once they delete their account */
  name?: string;
  agreedAt: string;
  wording: string;
  place: FoodbellPlace;
  reason: FoodbellReason;
  orderUrl?: string;
  emailedTo?: string;
  emailedAt?: string;
  emailResult?: 'sent' | 'logged' | 'disabled' | 'failed' | 'no_address';
}

export interface AddonsOverview {
  products: AddonProduct[];
  orders: AddonOrder[];
  offers: { _id: string; title: string; displayLabel?: string; endsAt?: string }[];
  alert: AlertReach & { perWeek: number; fromHour: number; untilHour: number; bookAheadDays: number; approval: boolean; test: boolean };
  foodbell: FoodbellOffer | null;
  business: { verified: boolean; live: boolean; address: string; phone?: string };
}

/** Social posts and promo videos: ordered on a page of their own, with photos, and checked by the owner. */
export const isContent = (key: AddonKey) => key === 'social_post' || key === 'promo_video';
export const isSetup = (key: AddonKey) => key === 'done_for_you';
/** Work our team does and the owner approves: each order has a page of its own. */
export const isService = (key: AddonKey) => isContent(key) || isSetup(key);
/** Where a service is ordered. */
export const orderForm = (key: AddonKey) => (isSetup(key) ? '/dashboard/addons/setup' : `/dashboard/addons/content?product=${key}`);

const GAPS: Record<SetupGap, string> = { photos: 'photos', menu: 'your menu', hours: 'opening hours', description: 'a description', offers: 'a live offer' };
/** "photos, your menu and opening hours" */
export function listGaps(missing: SetupGap[]): string {
  const names = missing.map((gap) => GAPS[gap]);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '');
}

export const priceLabel = (price: AddonPrice) => (price.inclusive ? `${money(price.total)} including VAT` : `${money(price.amount)}${price.vat ? ' + VAT' : ''}`);

/** The order's status in words. Staff also see what the owner sent that is waiting for them. */
export function addonStatus(order: Pick<AddonOrder, 'status' | 'ownerSent' | 'refundedAt' | 'refundDueAt'>, reader: 'owner' | 'staff' = 'owner'): { status: string; label: string } {
  const staff = reader === 'staff';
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
      return { status: 'pending', label: staff ? 'New' : 'Waiting to start' };
    case 'waiting_for_owner':
      return staff ? { status: 'scheduled', label: 'Waiting for owner' } : { status: 'pending', label: 'Waiting for you' };
    case 'ready_to_check':
      return { status: staff ? 'scheduled' : 'pending', label: 'Ready to check' };
    case 'in_progress':
      if (order.ownerSent === 'changes') return staff ? { status: 'pending', label: 'Changes asked for' } : { status: 'scheduled', label: 'Making changes' };
      if (order.ownerSent === 'reply' && staff) return { status: 'pending', label: 'Owner replied' };
      if (order.ownerSent === 'approval') return staff ? { status: 'pending', label: 'Approved, send the poster' } : { status: 'paid', label: 'Approved' };
      return { status: 'scheduled', label: 'In progress' };
    case 'done':
      return { status: 'paid', label: 'Done' };
    default:
      return { status: 'cancelled', label: order.refundedAt ? 'Refunded' : order.refundDueAt ? 'Refund on its way' : 'Cancelled' };
  }
}
