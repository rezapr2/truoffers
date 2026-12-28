import type { CheerioAPI } from 'cheerio';
import type { OfferType, Weekday } from '../../common/scraper.enums';
import type { WeekHours } from '../../opening-hours/opening-hours';

export interface FieldEvidence {
  sourceUrl: string;
  text: string;
  method: string;
}

export interface OfferSourceRef {
  url: string;
  pageTitle?: string;
  excerpt: string;
  checkedAt: Date;
}

// Spec §6, verbatim.
export interface ExtractedOffer {
  businessRef?: string;
  sources: OfferSourceRef[];
  title: string;
  shortDescription?: string;
  terms?: string;
  // The offer as the website words it, unchanged. Absent when the website only holds it as data.
  originalText?: string;
  offerType: OfferType;
  discountPercentage?: number;
  discountAmount?: number;
  // The most a percentage takes off, in pounds
  maxDiscount?: number;
  originalPrice?: number;
  promotionalPrice?: number;
  currency: 'GBP';
  promoCode?: string;
  minimumOrder?: number;
  requiredSpend?: number;
  freeItem?: string;
  // What the offer is on, for its title: only when an admin set it. Otherwise read from the words (offerItemOf).
  item?: string;
  collectionEligible?: boolean;
  deliveryEligible?: boolean;
  newCustomersOnly?: boolean;
  applicableProducts?: string[];
  eligibleWeekdays?: Weekday[];
  dailyStartTime?: string; // "HH:mm", Europe/London
  dailyEndTime?: string; // "HH:mm", Europe/London
  startDate?: string; // "YYYY-MM-DD", Europe/London, inclusive
  endDate?: string; // "YYYY-MM-DD", Europe/London, inclusive (expires at 23:59:59 local)
  evidence: Record<string, FieldEvidence>;
  extractionMethod: string;
  adapterId: string;
  adapterVersion: string;
  confidenceScore: number;
  contentFingerprint: string;
  lastCheckedAt: Date;
}

// Fields of ExtractedOffer that describe the offer itself and therefore need evidence when populated.
export const EVIDENCED_OFFER_FIELDS = [
  'title',
  'shortDescription',
  'terms',
  'offerType',
  'discountPercentage',
  'discountAmount',
  'maxDiscount',
  'originalPrice',
  'promotionalPrice',
  'promoCode',
  'minimumOrder',
  'requiredSpend',
  'freeItem',
  'item',
  'collectionEligible',
  'deliveryEligible',
  'newCustomersOnly',
  'applicableProducts',
  'eligibleWeekdays',
  'dailyStartTime',
  'dailyEndTime',
  'startDate',
  'endDate',
] as const;
export type EvidencedOfferField = (typeof EVIDENCED_OFFER_FIELDS)[number];

// Pipeline-only annotations carried alongside an extracted offer; never part of the spec interface.
export interface ExtractionSignals {
  structuredData: boolean;
  promotionalLanguage: boolean;
  benefitParsed: boolean;
  termsParsed: boolean;
  promoCodeFound: boolean;
  datesIdentified: boolean;
  aiOnly: boolean;
  stale: boolean;
  sourceLastModified?: Date;
}

export interface OfferExtraction {
  offer: ExtractedOffer;
  signals: ExtractionSignals;
  flags: string[]; // e.g. relative_date, year_inferred, variable_discount
  pageUrl: string;
  branchPath?: string;
}

export type PageRole = 'home' | 'offers' | 'menu' | 'business' | 'branch';

export interface DiscoveredPage {
  url: string;
  roles: PageRole[];
  priority: number;
  source: 'seed' | 'homepage_link' | 'listing_link' | 'sitemap';
  anchorText?: string;
}

export interface LoadedPage {
  url: string;
  finalUrl: string;
  status: number;
  title?: string;
  html: string;
  $: CheerioAPI;
  nofollow: boolean;
  lastModified?: Date;
  fetchedAt: Date;
  /** Rendered pages only: JSON the page's own scripts loaded from the website. In memory, never stored. */
  dataResponses?: PageDataResponse[];
}

export interface PageDataResponse {
  url: string;
  json: unknown;
}

export interface WebsiteContext {
  site: { id: string; domain: string; homepageUrl: string };
  runId: string;
  checkedAt: Date;
  signal: AbortSignal;
  // The page plan from discovery, when the pipeline has one.
  plan?: DiscoveredPage[];
  // Returns null when the page may not be used: gate denial, robots, noindex, page cap, wrong content type.
  loadPage(url: string): Promise<LoadedPage | null>;
  log(message: string, data?: Record<string, unknown>): void;
}

export interface AdapterMatchResult {
  canHandle: boolean;
  score: number;
  reasons: string[];
}

export interface ExtractedBusiness {
  branchPath: string;
  branchLabel?: string;
  name?: string;
  telephone?: string;
  address?: string;
  postcode?: string;
  town?: string;
  website?: string;
  orderUrl?: string;
  openingHours?: WeekHours;
  sourceUrl: string;
  evidence: Record<string, FieldEvidence>;
}

// Where on a website a cuisine was named, strongest first: its structured data, its name or title, its
// description, its main heading, a heading on its menu.
export type CuisineSource = 'jsonld' | 'name' | 'description' | 'h1' | 'menu';

// One mention of a cuisine on one page. `key` is the slug the cuisine (Category) usually has.
export interface CuisineHint {
  key: string;
  label: string;
  source: CuisineSource;
  evidence: FieldEvidence;
}

// A cuisine the website as a whole points to, for the admin to confirm when creating a listing from it.
export interface CuisineSuggestion {
  key: string;
  label: string;
  score: number;
  // Strong enough to pre-select
  likely: boolean;
  evidence: FieldEvidence[];
}

export interface OfferValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

// Spec §5, verbatim.
export interface TakeawayWebsiteAdapter {
  id: string;
  name: string;
  version: string;
  priority: number; // higher wins when several adapters can handle a site
  canHandle(ctx: WebsiteContext): Promise<AdapterMatchResult>;
  discoverPages(ctx: WebsiteContext): Promise<DiscoveredPage[]>;
  extractBusiness(ctx: WebsiteContext): Promise<ExtractedBusiness[]>; // array: multi-branch
  extractOffers(ctx: WebsiteContext, pages: DiscoveredPage[]): Promise<ExtractedOffer[]>;
  validateOffer(offer: ExtractedOffer): Promise<OfferValidationResult>;
}
