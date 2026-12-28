import { inflateSync } from 'node:zlib';
import { canonicalUkPostcode, normaliseUkPhone } from '../../../common/business-identity';
import { WEEKDAYS, type Weekday } from '../../../common/scraper.enums';
import { DAYS, parseDay, type WeekHours } from '../../../opening-hours/opening-hours';
import type { AdapterMatchResult, ExtractedBusiness, LoadedPage, OfferExtraction, PageRole, WebsiteContext } from '../adapter.types';
import { extractBusinessesFromHtml } from '../business-extractor';
import { foodhubPrerender, jsonSnippet } from '../embedded-data';
import { evidenceFor } from '../evidence';
import { businessesFromJsonLd, jsonLdNodes, offersFromJsonLd } from '../jsonld';
import { isIsoDate } from '../london-time';
import { collapse } from '../text';
import { mergeBusinesses, PageExtraction } from './builtin-adapter';
import { embeddedOffer, setEmbeddedField } from './embedded-offer';
import { branchPathOf, GenericHtmlAdapter } from './generic-html.adapter';
import { JsonLdAdapter } from './jsonld.adapter';
import { dealBenefitText, dealTitle, isDealItem, OFFER_CATEGORY } from './menu-deals';
import { PROVIDER_ADAPTER_PRIORITY } from './ordernest.adapter';

const MAX_DISCOUNTS = 20;
const MAX_DEALS = 40;
const MAX_DISCOUNT_CATEGORIES = 10;
// Item names listed as the products a category's discount or a Buy 1 Get 1 offer applies to.
const MAX_PRODUCTS = 20;
// A compressed menu may not expand past this.
const MAX_MENU_BYTES = 8 * 1024 * 1024;
const ALL_DAYS = '1,2,3,4,5,6,7';
const DISCOUNT_KEYS = ['type', 'value', 'amount', 'min_order', 'service_type', 'platform', 'days', 'first_time_user', 'start_date', 'end_date', 'start_time', 'end_time', 'maximum_discount_value', 'menu_item_id'];
const DEAL_KEYS = ['name', 'description', 'price', 'collection', 'delivery'];
const DAY_FIELDS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
// The store data the app asks for first, and that the page embeds for its own script.
const STORE_PATH = /\/api\/consumer\/store$/;
// A menu category named "... Deal" in the singular, which may or may not list deals.
const SINGULAR_DEAL = /\bdeal\b/i;
// A menu category whose name is itself a discount ("30% OFF Munch Box"), rather than a list of deals.
const DISCOUNT_HEADING = /(?:\b\d{1,3}\s?%|£\s?\d+(?:\.\d{1,2})?)\s?off\b|\bhalf[\s-]price\b/i;
// Foodhub's opening hours are keyed MON..SUN, each a list of sessions ("MON 15:00 - 04:59" or "15:00 - 04:59").
const HOURS_KEYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const;
// Menu items Foodhub marks as Buy 1 Get 1 offers, with the site's own wording for each.
const BOGO_WORDING = { BOGOF: 'Buy 1 Get 1 FREE', BOGOH: 'Buy 1 & Get 50% OFF on 2nd' } as const;
// A menu item whose description opens with a discount on itself ("30% off. Breaded chicken fillet ...").
const ITEM_DISCOUNT = /^(\d{1,3})\s?%\s?off\b/i;
const MAX_ITEM_DISCOUNTS = 5;

type Json = Record<string, unknown>;
type Ctx = Pick<WebsiteContext, 'checkedAt'>;

const money = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(2));
const isRecord = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);
const switchedOff = (value: unknown) => value === 0 || value === '0' || value === false;
const shownOnline = (record: Json) => !switchedOff(record.show_online) && String(record.hidden ?? '0') !== '1';
const plain = (value: unknown) => collapse(String(value ?? '').replace(/<[^>]*>/g, ' '));
const clockTime = (value: unknown) => (typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d/.test(value) ? value.slice(0, 5) : undefined);
// "birmingham" as typed into the platform reads "Birmingham"; anything already capitalised is left alone.
const tidyCase = (text: string) => (text === text.toLowerCase() ? text.replace(/\b[a-z]/g, (c) => c.toUpperCase()) : text);

// Every advanced discount the page carries: in its prerender data, and in what its app loaded while rendering.
function advancedDiscounts(page: LoadedPage): Json[] {
  const lists: unknown[] = [foodhubPrerender(page.$)?.store.advanced_discounts];
  for (const { json } of page.dataResponses ?? []) {
    if (isRecord(json)) lists.push(json.advanced_discounts, isRecord(json.data) ? json.data.advanced_discounts : undefined);
  }
  const seen = new Set<string>();
  const out: Json[] = [];
  for (const list of lists) {
    for (const discount of Array.isArray(list) ? list : []) {
      const key = isRecord(discount) ? jsonSnippet(discount, DISCOUNT_KEYS) : '';
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(discount as Json);
    }
  }
  return out;
}

// The store's own record (name, address, phone, hours): embedded in the page, or as the page's app loaded it.
function foodhubStore(page: LoadedPage): Json | undefined {
  const candidates: unknown[] = [foodhubPrerender(page.$)?.store];
  for (const { url, json } of page.dataResponses ?? []) {
    if (STORE_PATH.test(new URL(url).pathname)) candidates.push(json, isRecord(json) ? json.data : undefined);
  }
  return candidates.find((store): store is Json => isRecord(store) && !!plain(store.name) && !!(store.postcode || store.phone));
}

// The menu the app loaded while rendering: categories > subcat > item, often zlib-compressed and base64-encoded.
function menuCategories(page: LoadedPage): Json[] {
  const out: Json[] = [];
  for (const { url, json } of page.dataResponses ?? []) {
    if (!/\/menu\//i.test(new URL(url).pathname)) continue;
    const entries = Array.isArray(json) ? json : isRecord(json) && Array.isArray(json.data) ? json.data : [];
    for (const entry of entries) {
      const decoded = typeof entry === 'string' ? inflated(entry) : entry;
      for (const category of Array.isArray(decoded) ? decoded : [decoded]) {
        if (isRecord(category) && Array.isArray(category.subcat)) out.push(category);
      }
    }
  }
  return out;
}

function inflated(encoded: string): unknown {
  try {
    return JSON.parse(inflateSync(Buffer.from(encoded, 'base64'), { maxOutputLength: MAX_MENU_BYTES }).toString('utf8'));
  } catch {
    return undefined;
  }
}

// Each visible sub-category of the menu, with the category above it.
function* subcategories(page: LoadedPage): Generator<{ category: Json; subcat: Json; heading: string; items: Json[] }> {
  for (const category of menuCategories(page)) {
    if (!shownOnline(category)) continue;
    for (const subcat of category.subcat as unknown[]) {
      if (!isRecord(subcat) || !shownOnline(subcat)) continue;
      const items = (Array.isArray(subcat.item) ? subcat.item : []).filter((item): item is Json => isRecord(item) && shownOnline(item));
      yield { category, subcat, heading: `${plain(category.name)} ${plain(subcat.name)}`, items };
    }
  }
}

// When a menu record (category, sub-category, item) can be ordered: every level has to allow it.
function availability(chain: Json[]): { collection: boolean; delivery: boolean; days: Weekday[] } {
  return {
    collection: chain.every((r) => !switchedOff(r.collection)),
    delivery: chain.every((r) => !switchedOff(r.delivery)),
    days: WEEKDAYS.filter((_, i) => chain.every((r) => !switchedOff(r[DAY_FIELDS[i]]))),
  };
}

const orderable = (a: ReturnType<typeof availability>) => (a.collection || a.delivery) && a.days.length > 0;
const bogoKind = (item: Json) => {
  const kind = String(item.offer ?? '').toUpperCase();
  return kind === 'BOGOF' || kind === 'BOGOH' ? kind : undefined;
};
// "30" for an item described "30% off. Breaded chicken ...", if it isn't a Buy 1 Get 1 item (reported as that).
const itemDiscount = (item: Json) => {
  const percent = bogoKind(item) ? undefined : ITEM_DISCOUNT.exec(plain(item.description))?.[1];
  return percent && Number(percent) > 0 && Number(percent) < 100 ? percent : undefined;
};

/**
 * The order types a discount's `service_type` stands for, as the website words it: 1 "Valid on Delivery orders
 * only", 2 "Valid on Pickup orders only", anything else "Valid on Delivery & Pickup". Not stated when it's missing.
 */
function serviceOf(serviceType: unknown): { collection: boolean; delivery: boolean } | undefined {
  if (serviceType === undefined || serviceType === null || serviceType === '') return undefined;
  const n = Number(serviceType);
  return { collection: n !== 1, delivery: n !== 2 };
}

/** The hours the website shows: its Pickup hours, or Delivery for a takeaway that only delivers. */
function storeHours(store: Json): { hours: WeekHours; sessions: Json } | undefined {
  const advanced = isRecord(store.opening_hours) && isRecord(store.opening_hours.advanced) ? store.opening_hours.advanced : undefined;
  if (!advanced) return undefined;
  const order = switchedOff(store.show_collection) ? ['Delivery'] : ['Collection', 'Restaurant', 'Delivery'];
  for (const service of order) {
    const sessions = advanced[service];
    if (!isRecord(sessions)) continue;
    const hours: WeekHours = {};
    HOURS_KEYS.forEach((key, i) => {
      const list = (Array.isArray(sessions[key]) ? (sessions[key] as unknown[]) : []).filter((s): s is string => typeof s === 'string');
      const ranges = list.map((s) => s.replace(/^[a-z]{3}\s+/i, '').trim()).filter(Boolean);
      // A day with no sessions isn't stated as closed: it is left out rather than guessed.
      const day = ranges.length ? parseDay(ranges.join(', '), 'clock') : null;
      if (day) hours[DAYS[i]] = day;
    });
    if (Object.keys(hours).length >= 5) return { hours, sessions: { [service]: sessions } };
  }
  return undefined;
}

/**
 * The takeaway's details as the platform holds them, which is what the website itself shows (its footer address,
 * phone and opening hours). Read in preference to the page's structured data, whose hours Foodhub simplifies.
 */
function storeBusiness(store: Json, page: LoadedPage, branchPath: string, prefix: string): ExtractedBusiness {
  const url = page.finalUrl;
  const business: ExtractedBusiness = { branchPath, sourceUrl: url, evidence: {} };
  const cite = (field: string, text: string) => (business.evidence[field] = evidenceFor(url, text, `${prefix}:${field}`));

  business.name = plain(store.name);
  cite('name', jsonSnippet(store, ['name']));
  const phone = normaliseUkPhone(plain(store.phone));
  if (phone) {
    business.telephone = phone;
    cite('telephone', jsonSnippet(store, ['phone']));
  }
  // "40 Horse Fair, Birmingham", as the website's footer shows it; the town field can hold "Rednal,birmingham".
  const lines = [collapse(`${plain(store.number)} ${plain(store.street)}`), ...plain(store.town).split(',').map((part) => part.trim())].filter(Boolean).map(tidyCase);
  const address = lines.filter((line, i) => lines.findIndex((other) => other.toLowerCase() === line.toLowerCase()) === i);
  if (address.length) {
    business.address = address.join(', ');
    cite('address', jsonSnippet(store, ['number', 'street', 'town']));
  }
  const postcode = canonicalUkPostcode(plain(store.postcode));
  if (postcode) {
    business.postcode = postcode;
    cite('postcode', jsonSnippet(store, ['postcode']));
  }
  const town = tidyCase(plain(store.city) || plain(store.town).split(',')[0].trim());
  if (town) {
    business.town = town;
    cite('town', jsonSnippet(store, ['city', 'town']));
  }
  business.website = `${new URL(url).protocol}//${new URL(url).host}/`;
  cite('website', store.url || store.host ? jsonSnippet(store, ['url', 'host']) : url);
  const hours = storeHours(store);
  if (hours) {
    business.openingHours = hours.hours;
    cite('openingHours', JSON.stringify(hours.sessions));
  }
  return business;
}

// Only the links of a business read from the page's text: the platform's record is the better source for the rest.
function linksOnly(business: ExtractedBusiness, branchPath: string): ExtractedBusiness {
  const { website, orderUrl, sourceUrl } = business;
  const evidence = Object.fromEntries(Object.entries(business.evidence).filter(([field]) => field === 'website' || field === 'orderUrl'));
  return { branchPath, sourceUrl, website, orderUrl, evidence };
}

// The page's structured data or text restating an offer read above more loosely is the same promotion, not another
// one: "Get 35% Off" for the store's "35% off orders over £20", or the "Buy 1 Get 1 FREE" Foodhub's app tags one
// dish with in a rendered page's structured data, for the menu's Buy 1 Get 1 offer on select items.
function restatesFound(other: OfferExtraction, discounts: OfferExtraction[], bogos: OfferExtraction[]): boolean {
  const a = other.offer;
  if (a.promoCode) return false;
  if (bogos.some(({ offer: b }) => b.offerType === a.offerType)) return true;
  return discounts.some(({ offer: d }) => {
    const sameBenefit =
      a.discountPercentage !== undefined ? a.discountPercentage === d.discountPercentage : a.discountAmount !== undefined && a.discountAmount === d.discountAmount;
    return sameBenefit && (a.minimumOrder === undefined || a.minimumOrder === d.minimumOrder);
  });
}

// Sets the order types the platform states for an offer, if it isn't both.
function setOrderTypes(extraction: OfferExtraction, service: { collection: boolean; delivery: boolean }, sourceText: string, prefix: string) {
  if (service.collection === service.delivery) {
    setEmbeddedField(extraction, 'collectionEligible', true, sourceText, prefix);
    setEmbeddedField(extraction, 'deliveryEligible', true, sourceText, prefix);
    return;
  }
  setEmbeddedField(extraction, 'collectionEligible', service.collection, sourceText, prefix);
  setEmbeddedField(extraction, 'deliveryEligible', service.delivery, sourceText, prefix);
}

/**
 * Code adapter for Foodhub, a white-label ordering platform (spec §2.3). Foodhub pages are built in the
 * browser from data the page embeds or its app loads, and this adapter reads that data, never Foodhub's API:
 * - the store's record: the takeaway's name, address, phone and opening hours, and its discounts, from base64
 *   JSON the page embeds for its own script (`#prerender-data`) or the store data its app loaded in a render;
 * - the menu its app loads in the browser: deals in offer categories ("Meal Deals", "Collection Offers"), a
 *   category named as a discount ("30% OFF Munch Box"), items marked Buy 1 Get 1, and items described as a
 *   discount on themselves ("30% off. Breaded chicken fillet ..."). The last two are one offer "on select items"
 *   each, as the website's offers list shows Buy 1 Get 1, never a deal per item at the item's price.
 *
 * Each discount's `service_type` says whether it is for delivery, collection or both, as the website's own
 * offer details do. Its `days` don't say for certain which number is which weekday (Foodhub's own code counts
 * them two ways), so an offer on some days only is flagged for the reviewer. The store's `offer_status` isn't a
 * guide: a live site showed its discount to visitors while that said INACTIVE.
 */
export class FoodhubAdapter extends GenericHtmlAdapter {
  readonly id: string = 'provider-foodhub';
  readonly name: string = 'Foodhub provider';
  readonly version: string = '1.3.1';
  readonly priority: number = PROVIDER_ADAPTER_PRIORITY;
  readonly menuNeedsRendering: boolean = true;
  // The store (with its discounts) is the first thing the app asks for once its script bundles have loaded.
  readonly renderExpects: RegExp = STORE_PATH;
  private readonly structured = new JsonLdAdapter();

  static recognises(page: LoadedPage): string[] {
    const reasons: string[] = [];
    if (foodhubPrerender(page.$)) reasons.push('Foodhub page data');
    if (/\/\/assets\.foodhub\.co(?:m|\.uk)\//i.test(page.html)) reasons.push('assets from assets.foodhub.com');
    return reasons;
  }

  async canHandle(ctx: WebsiteContext): Promise<AdapterMatchResult> {
    const homepage = await ctx.loadPage(ctx.site.homepageUrl);
    if (!homepage) return { canHandle: false, score: 0, reasons: ['homepage unavailable'] };
    const reasons = FoodhubAdapter.recognises(homepage);
    return reasons.length ? { canHandle: true, score: 100, reasons } : { canHandle: false, score: 0, reasons: ['not a Foodhub site'] };
  }

  extractFromPage(page: LoadedPage, roles: PageRole[], ctx: Ctx): PageExtraction {
    const store = foodhubStore(page);
    const discounts = this.discounts(page, roles, ctx);
    const bogos = this.bogoOffers(page, roles, ctx);
    const offers = [
      ...discounts,
      ...this.menuDeals(page, roles, ctx),
      ...this.discountCategories(page, roles, ctx),
      ...bogos,
      ...this.itemDiscounts(page, roles, ctx),
    ];
    const known = new Set(offers.map((d) => d.offer.contentFingerprint));
    const unseen = (o: OfferExtraction) => !known.has(o.offer.contentFingerprint) && !restatesFound(o, discounts, bogos);

    // Without the store's record, the page is read like any other: its structured data, then its text.
    if (!store) {
      const base = this.structured.extractFromPage(page, roles, ctx);
      return { businesses: base.businesses, offers: [...offers, ...base.offers.filter(unseen)] };
    }

    // With it, the page's text is only Foodhub's rendering of the same data, and reading it again finds the offer
    // details' small print ("Up to £25 savings") or a run-together footer as an address. Structured data stays, for
    // anything it describes that the data above doesn't.
    const branchPath = branchPathOf(page, roles) ?? '/';
    const nodes = jsonLdNodes(page.$);
    const businesses = mergeBusinesses([
      storeBusiness(store, page, branchPath, `provider:${this.id}@${this.version}`),
      ...businessesFromJsonLd(nodes, page).map((b) => ({ ...b, branchPath })),
      ...extractBusinessesFromHtml(page, { branchPath }).map((b) => linksOnly(b, branchPath)),
    ]);
    const structured = offersFromJsonLd(nodes, page, {
      sourceUrl: page.finalUrl,
      pageTitle: page.title,
      checkedAt: ctx.checkedAt,
      adapterId: this.structured.id,
      adapterVersion: this.structured.version,
      extractionMethod: 'jsonld',
      lastModified: page.lastModified,
    });
    return { businesses, offers: [...offers, ...structured.filter(unseen)] };
  }

  private discounts(page: LoadedPage, roles: PageRole[], ctx: Ctx): OfferExtraction[] {
    const prefix = `provider:${this.id}@${this.version}`;
    const out: OfferExtraction[] = [];
    for (const discount of advancedDiscounts(page).slice(0, MAX_DISCOUNTS)) {
      // The website leaves out discounts for its mobile app only, and cash discounts.
      if (String(discount.platform ?? '').toUpperCase() === 'MOBILE') continue;
      const type = String(discount.type ?? '').toUpperCase();
      const minOrder = Number(discount.min_order) || 0;
      const percent = type === 'PERCENTAGE' ? Number(discount.value) : undefined;
      const amount = type === 'FLAT' ? Number(discount.amount) || Number(discount.value) : undefined;
      // "Get a Free Gift": an item of the customer's choice on orders over the minimum.
      const gift = type === 'ITEM' && minOrder > 0;
      if (!(percent && percent > 0 && percent <= 100) && !(amount && amount > 0) && !gift) continue;

      const service = serviceOf(discount.service_type);
      const only = service && service.collection !== service.delivery ? (service.delivery ? 'delivery ' : 'collection ') : '';
      const orders = minOrder > 0 ? ` ${only}orders over £${money(minOrder)}` : only ? ` ${only}orders` : '';
      const headline = gift ? `Free gift on${orders}` : `${percent ? `${percent}%` : `£${money(amount!)}`} off${orders}`;
      const sourceText = jsonSnippet(discount, DISCOUNT_KEYS);
      // The parser reads a gift as a free item; its name is the platform's word for it.
      const benefitText = gift ? `Free item on${orders}` : undefined;
      const extraction = embeddedOffer({ page, roles, ctx, adapterId: this.id, adapterVersion: this.version, headline, benefitText, sourceText, worded: false });
      if (!extraction) continue;

      if (gift) setEmbeddedField(extraction, 'freeItem', 'Gift', sourceText, prefix);
      if (minOrder > 0 && !extraction.offer.minimumOrder) setEmbeddedField(extraction, 'minimumOrder', minOrder, sourceText, prefix);
      if (service) setOrderTypes(extraction, service, sourceText, prefix);
      if (discount.first_time_user === 'YES') setEmbeddedField(extraction, 'newCustomersOnly', true, sourceText, prefix);
      if (typeof discount.start_date === 'string' && isIsoDate(discount.start_date)) setEmbeddedField(extraction, 'startDate', discount.start_date, sourceText, prefix);
      if (typeof discount.end_date === 'string' && isIsoDate(discount.end_date)) setEmbeddedField(extraction, 'endDate', discount.end_date, sourceText, prefix);
      const from = clockTime(discount.start_time);
      const until = clockTime(discount.end_time);
      if (from && until) {
        setEmbeddedField(extraction, 'dailyStartTime', from, sourceText, prefix);
        setEmbeddedField(extraction, 'dailyEndTime', until, sourceText, prefix);
      }
      const cap = Number(discount.maximum_discount_value);
      if (cap > 0 && !gift) {
        setEmbeddedField(extraction, 'terms', `Up to £${money(cap)} off`, sourceText, prefix);
        if (percent) setEmbeddedField(extraction, 'maxDiscount', cap, sourceText, prefix);
      }

      // Which number is which weekday isn't certain; only "every day" is.
      if (discount.days && String(discount.days).replace(/\s/g, '') !== ALL_DAYS) extraction.flags.push('weekdays_unconfirmed');
      // Tied to one menu item, which the discount doesn't name.
      if (discount.menu_item_id !== undefined && discount.menu_item_id !== null) extraction.flags.push('single_item_unconfirmed');
      out.push(extraction);
    }
    return out;
  }

  // Deals the takeaway lists as menu items under an offers category, with the days and order types the menu states.
  private menuDeals(page: LoadedPage, roles: PageRole[], ctx: Ctx): OfferExtraction[] {
    const prefix = `provider:${this.id}@${this.version}`;
    const seen = new Set<string>();
    const out: OfferExtraction[] = [];
    for (const { category, subcat, heading, items } of subcategories(page)) {
      // "Exclusive Deal" in the singular can also be a product line ("Chocolate Pizza Deal" lists chocolate pizzas at
      // their usual prices), so there only the items that are deals themselves count.
      const singular = !OFFER_CATEGORY.test(heading) && SINGULAR_DEAL.test(heading);
      if (!OFFER_CATEGORY.test(heading) && !singular) continue;
      for (const item of items) {
        if (out.length >= MAX_DEALS) return out;
        const name = plain(item.name);
        const description = plain(item.description);
        const price = Number(item.price);
        const key = String(item.id ?? name);
        // An offers category can also list dishes on Buy 1 Get 1 or a percentage off, at their usual or reduced
        // price: those are the offers read below, not deals at that price.
        if (bogoKind(item) || itemDiscount(item)) continue;
        if (!name || !(price > 0) || seen.has(key) || (singular && !isDealItem(name, description))) continue;
        seen.add(key);

        const when = availability([category, subcat, item]);
        if (!orderable(when)) continue;

        const sourceText = jsonSnippet(item, when.days.length < WEEKDAYS.length ? [...DEAL_KEYS, ...DAY_FIELDS] : DEAL_KEYS);
        const input = { page, roles, ctx, adapterId: this.id, adapterVersion: this.version, headline: dealTitle(name, description), description, sourceText };
        // The item's own wording first ("Buy one get one free"); else the deal its price makes.
        const extraction = embeddedOffer(input) ?? embeddedOffer({ ...input, benefitText: dealBenefitText(name, description, price) });
        if (!extraction) continue;
        if (!when.delivery || /\bcollection\b/i.test(heading)) setOrderTypes(extraction, { collection: true, delivery: false }, sourceText, prefix);
        else if (!when.collection) setOrderTypes(extraction, { collection: false, delivery: true }, sourceText, prefix);
        if (when.days.length < WEEKDAYS.length) setEmbeddedField(extraction, 'eligibleWeekdays', [...when.days], sourceText, prefix);
        out.push(extraction);
      }
    }
    return out;
  }

  // A menu category named as a discount ("30% OFF Munch Box"): one offer, on the items listed under it.
  private discountCategories(page: LoadedPage, roles: PageRole[], ctx: Ctx): OfferExtraction[] {
    const prefix = `provider:${this.id}@${this.version}`;
    const seen = new Set<string>();
    const out: OfferExtraction[] = [];
    for (const { category, subcat, heading, items } of subcategories(page)) {
      if (out.length >= MAX_DISCOUNT_CATEGORIES) break;
      if (OFFER_CATEGORY.test(heading) || SINGULAR_DEAL.test(heading) || !DISCOUNT_HEADING.test(heading)) continue;
      const title = DISCOUNT_HEADING.test(plain(subcat.name)) ? plain(subcat.name) : plain(category.name);
      const products = items.filter((item) => orderable(availability([category, subcat, item]))).map((item) => plain(item.name)).filter(Boolean);
      if (products.length === 0 || seen.has(title.toLowerCase())) continue;
      seen.add(title.toLowerCase());

      const sourceText = JSON.stringify({ name: title, item: products.slice(0, MAX_PRODUCTS) });
      const extraction = embeddedOffer({ page, roles, ctx, adapterId: this.id, adapterVersion: this.version, headline: title, sourceText });
      if (!extraction) continue;
      setEmbeddedField(extraction, 'applicableProducts', products.slice(0, MAX_PRODUCTS), sourceText, prefix);
      const when = availability([category, subcat]);
      if (when.collection !== when.delivery) setOrderTypes(extraction, when, sourceText, prefix);
      out.push(extraction);
    }
    return out;
  }

  // Items the menu marks "BOGOF" or "BOGOH": the website lists each kind as one offer "on select items".
  private bogoOffers(page: LoadedPage, roles: PageRole[], ctx: Ctx): OfferExtraction[] {
    const prefix = `provider:${this.id}@${this.version}`;
    const out: OfferExtraction[] = [];
    for (const [kind, group] of this.itemGroups(page, bogoKind)) {
      const found = this.selectItemsOffer(page, roles, ctx, BOGO_WORDING[kind], group, ['name', 'offer']);
      if (!found) continue;
      const { extraction, sourceText } = found;
      if (kind === 'BOGOH') {
        // Half price on the second item: a multi-buy, not 50% off the order.
        delete extraction.offer.discountPercentage;
        delete extraction.offer.evidence.discountPercentage;
        setEmbeddedField(extraction, 'offerType', 'multi_buy', sourceText, prefix);
      }
      out.push(extraction);
    }
    return out;
  }

  // Items described as a discount on themselves ("30% off. Breaded chicken ..."): one offer per percentage.
  private itemDiscounts(page: LoadedPage, roles: PageRole[], ctx: Ctx): OfferExtraction[] {
    const out: OfferExtraction[] = [];
    for (const [percent, group] of [...this.itemGroups(page, itemDiscount)].slice(0, MAX_ITEM_DISCOUNTS)) {
      const found = this.selectItemsOffer(page, roles, ctx, `${percent}% off select items`, group, ['name', 'description']);
      if (found) out.push(found.extraction);
    }
    return out;
  }

  // The menu's orderable items, grouped by the offer `kindOf` reads on each, with the order types they allow.
  private itemGroups<K extends string>(page: LoadedPage, kindOf: (item: Json) => K | undefined) {
    const groups = new Map<K, { items: Json[]; collection: boolean; delivery: boolean }>();
    for (const { category, subcat, items } of subcategories(page)) {
      for (const item of items) {
        const kind = kindOf(item);
        const when = availability([category, subcat, item]);
        if (!kind || !orderable(when) || !plain(item.name)) continue;
        const group = groups.get(kind) ?? { items: [], collection: false, delivery: false };
        group.items.push(item);
        group.collection ||= when.collection;
        group.delivery ||= when.delivery;
        groups.set(kind, group);
      }
    }
    return groups;
  }

  // One offer on the items listed, named as the website names it, with the order types the items allow.
  private selectItemsOffer(
    page: LoadedPage,
    roles: PageRole[],
    ctx: Ctx,
    headline: string,
    group: { items: Json[]; collection: boolean; delivery: boolean },
    keys: string[],
  ): { extraction: OfferExtraction; sourceText: string } | undefined {
    const prefix = `provider:${this.id}@${this.version}`;
    const products = [...new Set(group.items.map((item) => plain(item.name)))].slice(0, MAX_PRODUCTS);
    if (products.length === 0) return undefined;
    const sourceText = JSON.stringify(group.items.slice(0, MAX_PRODUCTS).map((item) => JSON.parse(jsonSnippet(item, keys)) as unknown));
    const extraction = embeddedOffer({ page, roles, ctx, adapterId: this.id, adapterVersion: this.version, headline, description: 'On select items', sourceText });
    if (!extraction) return undefined;
    setEmbeddedField(extraction, 'applicableProducts', products, sourceText, prefix);
    if (group.collection !== group.delivery) setOrderTypes(extraction, group, sourceText, prefix);
    return { extraction, sourceText };
  }
}
