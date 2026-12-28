import type { CheerioAPI } from 'cheerio';
import { normaliseUkPhone } from '../../../common/business-identity';
import { WEEKDAYS, type Weekday } from '../../../common/scraper.enums';
import { hostMatchesDomain } from '../../safety/url';
import { INTAKE_LIMITS } from '../../scraper.constants';
import type { AdapterMatchResult, DiscoveredPage, ExtractedBusiness, LoadedPage, OfferExtraction, PageRole, WebsiteContext } from '../adapter.types';
import { addressFrom } from '../business-extractor';
import { jsonSnippet, referencedHosts, tanstackRouterData } from '../embedded-data';
import { evidenceFor } from '../evidence';
import { businessesFromJsonLd, jsonLdNodes } from '../jsonld';
import { pagePriority } from '../page-classifier';
import { collapse } from '../text';
import { Discovery, PageExtraction } from './builtin-adapter';
import { embeddedOffer, setEmbeddedField } from './embedded-offer';
import { GenericHtmlAdapter } from './generic-html.adapter';
import { JsonLdAdapter } from './jsonld.adapter';
import { dealBenefitText, dealTitle, OFFER_CATEGORY, pounds } from './menu-deals';
import { PROVIDER_ADAPTER_PRIORITY } from './ordernest.adapter';

// The platform's API host, which every page it serves names in a dns-prefetch link.
const ORDERYOYO_DOMAIN = 'oyyservices.com';
const ATTRIBUTION = /\borderyoyo\s*©/i;
const MAX_OFFERS = 30;
const MAX_PRODUCTS = 20;
// Categories named in an offer's title; more are counted there and listed in its description.
const MAX_NAMED = 3;
const SLUG = /^[\w-]+$/;
const AVAILABILITY_KEYS = ['disabledOnDays', 'activeFrom', 'activeTo'];
const DISCOUNT_KEYS = ['title', 'discount', 'deliveryDiscount', 'takeawayDiscount'];
// Takeaways put emoji around their wording ("🍕 Get 15% off 🍕"), which isn't part of it.
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\u200D|\u20E3|\uFE0F/gu;

type Json = Record<string, unknown>;
type Ctx = Pick<WebsiteContext, 'checkedAt'>;

const isRecord = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);
const record = (value: unknown): Json => (isRecord(value) ? value : {});
const records = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isRecord) : []);
const textOf = (value: unknown) => (typeof value === 'string' ? collapse(value) : '');
const positive = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined);
const percentage = (value: unknown) => (positive(value) && (value as number) <= 100 ? (value as number) : 0);
const clockTime = (value: unknown) => /^([01]\d|2[0-3]):[0-5]\d/.exec(textOf(value))?.[0];
// Wording as a customer reads it: "2 XL pizzas,4 regular fries" lacks a space, not a thousand.
const tidy = (value: unknown) => collapse(textOf(value).replace(EMOJI, ' ')).replace(/(?<=[a-z)]),(?=\S)/gi, ', ');

interface OrderYoyoData {
  // The takeaway the page is about; none on the front page of a business with several.
  takeaway?: Json;
  takeaways: Json[];
  categories: Json[];
}

/**
 * What the page holds for its own script: the takeaway (or the list of them, for a business with several) and its menu.
 * Only named fields of it are ever read, because it also holds the owner's name.
 */
function pageData($: CheerioAPI): OrderYoyoData | null {
  const root = record(tanstackRouterData($));
  const tenant = records(root.matches)
    .map((match) => record(match.b).tenant)
    .find(isRecord);
  if (!tenant) return null;
  const takeaways = records(tenant.restaurants);
  const takeaway = isRecord(tenant.restaurant) ? tenant.restaurant : takeaways.length === 1 ? takeaways[0] : undefined;
  const queries = records(record(record(root.dehydratedData).query).initial);
  const menu = queries.find(({ queryKey }) => {
    const [api, kind, menuOf] = Array.isArray(queryKey) ? queryKey : [];
    return api === 'mms' && kind === 'restaurant' && !!takeaway && String(record(menuOf).restaurantId) === String(takeaway.id);
  });
  return { takeaway, takeaways, categories: records(record(record(menu?.state).data).categories) };
}

interface Availability {
  days: Weekday[];
  from?: string;
  until?: string;
  // The page data that limits it, for the offer's evidence. Empty when the category is always available.
  source: string;
}

// What the website words as "This product category is only available Monday - Thursday between 17:00 - 21:00".
function availabilityOf(category: Json): Availability {
  const off = (Array.isArray(category.disabledOnDays) ? category.disabledOnDays : []).map((day) => String(day).slice(0, 3).toLowerCase());
  const days = WEEKDAYS.filter((day) => !off.includes(day));
  const from = clockTime(category.activeFrom);
  const until = clockTime(category.activeTo);
  const hours = from && until ? { from, until } : {};
  return { days, ...hours, source: days.length < WEEKDAYS.length || from ? jsonSnippet(category, AVAILABILITY_KEYS) : '' };
}

/**
 * Code adapter for OrderYoyo, a white-label ordering platform (spec §2.3). Its client sites are rendered on the server,
 * and each page carries the takeaway's details and whole menu as data for its own script. This reads that data, never
 * OrderYoyo's API, and runs only on websites whose OrderYoyo policy permits crawling: the crawl gate enforces that.
 *
 * The data is read rather than the visible menu because the menu shows an item's smallest size as if it were its
 * only price.
 *
 * The message above the menu is the takeaway's own wording, which the platform doesn't tie to a discount it applies.
 * One that states no minimum spend or order type is flagged for the reviewer.
 */
export class OrderYoyoAdapter extends GenericHtmlAdapter {
  readonly id: string = 'provider-orderyoyo';
  readonly name: string = 'OrderYoyo provider';
  readonly version: string = '1.0.0';
  readonly priority: number = PROVIDER_ADAPTER_PRIORITY;
  private readonly structured = new JsonLdAdapter();

  // OrderYoyo's signature (its footer, or its API host) and its own page structure together: an independent takeaway
  // that only links to its OrderYoyo page is not an OrderYoyo site.
  static recognises(page: LoadedPage): string[] {
    const { $ } = page;
    const signature: string[] = [];
    if (ATTRIBUTION.test(collapse($('footer').text()))) signature.push('footer "OrderYOYO ©"');
    if (referencedHosts($).some((h) => hostMatchesDomain(h, ORDERYOYO_DOMAIN))) signature.push(`assets from ${ORDERYOYO_DOMAIN}`);
    if (!signature.length) return [];
    if (pageData($)) return [...signature, 'OrderYoyo page data'];
    return $('[data-testid="menu-category"] [data-testid="menu-item"]').length ? [...signature, 'OrderYoyo menu markup'] : [];
  }

  async canHandle(ctx: WebsiteContext): Promise<AdapterMatchResult> {
    const homepage = await ctx.loadPage(ctx.site.homepageUrl);
    if (!homepage) return { canHandle: false, score: 0, reasons: ['homepage unavailable'] };
    const reasons = OrderYoyoAdapter.recognises(homepage);
    return reasons.length ? { canHandle: true, score: 100, reasons } : { canHandle: false, score: 0, reasons: ['not an OrderYoyo site'] };
  }

  // Every page carries the same details and menu, so the homepage is enough when it has a menu. When it doesn't (a
  // landing page, or the front page of a business with several takeaways), each takeaway's menu page is read as well.
  async discover(ctx: WebsiteContext): Promise<Discovery> {
    const found = await super.discover(ctx);
    const homepage = await ctx.loadPage(ctx.site.homepageUrl);
    const data = homepage && !homepage.nofollow ? pageData(homepage.$) : null;
    if (!homepage || !data) return found;
    const several = data.takeaways.length > 1;
    const roles: PageRole[] = several ? ['menu', 'branch'] : ['menu'];
    const menus = data.categories.length && !several ? [] : data.takeaways.filter(({ slug }) => SLUG.test(textOf(slug))).slice(0, INTAKE_LIMITS.maxBranchesPerSite);
    const pages = menus.map(
      ({ slug, name }): DiscoveredPage => ({
        url: new URL(`/${textOf(slug)}`, homepage.finalUrl).toString(),
        roles,
        priority: pagePriority(roles),
        source: 'homepage_link',
        anchorText: textOf(name),
      }),
    );
    // When the data doesn't name a menu page either, the homepage's own links are the only way to one.
    const linked: PageRole[] = data.categories.length || pages.length ? ['home'] : ['home', 'menu', 'offers'];
    return { pages: [...found.pages.filter((page) => page.roles.some((role) => linked.includes(role))), ...pages], offsite: found.offsite };
  }

  extractFromPage(page: LoadedPage, roles: PageRole[], ctx: Ctx): PageExtraction {
    const data = pageData(page.$);
    // Without its data, the page is read like any other: its structured data, then its text.
    if (!data) return this.structured.extractFromPage(page, roles, ctx);
    const businesses = (data.takeaway ? [data.takeaway] : data.takeaways).slice(0, INTAKE_LIMITS.maxBranchesPerSite).map((takeaway) => this.businessOf(takeaway, data, page));
    const branchPath = data.takeaway ? branchPathFor(data.takeaway, data) : undefined;
    const promo = record(data.takeaway?.promo);
    const offers = [
      ...this.messages(promo, page, ctx),
      ...this.freeDelivery(promo, page, ctx),
      ...this.freeProducts(data.categories, page, ctx),
      ...this.categoryDiscounts(data.categories, page, ctx),
      ...this.menuDeals(data.categories, page, ctx),
    ].slice(0, MAX_OFFERS);
    return { businesses, offers: offers.map((offer) => ({ ...offer, branchPath })) };
  }

  private offer(page: LoadedPage, ctx: Ctx, wording: { headline: string; description?: string; benefitText?: string; sourceText: string; worded?: false }): OfferExtraction | null {
    // The branch comes from the page's data, not from its address: see extractFromPage.
    return embeddedOffer({ page, roles: [], ctx, adapterId: this.id, adapterVersion: this.version, ...wording });
  }

  private set<K extends keyof OfferExtraction['offer']>(extraction: OfferExtraction, field: K, value: OfferExtraction['offer'][K], sourceText: string) {
    setEmbeddedField(extraction, field, value, sourceText, `provider:${this.id}@${this.version}`);
  }

  private setOrderType(extraction: OfferExtraction, only: 'collection' | 'delivery', sourceText: string) {
    this.set(extraction, 'collectionEligible', only === 'collection', sourceText);
    this.set(extraction, 'deliveryEligible', only === 'delivery', sourceText);
  }

  private setAvailability(extraction: OfferExtraction, { days, from, until }: Availability, sourceText: string) {
    if (days.length < WEEKDAYS.length) this.set(extraction, 'eligibleWeekdays', days, sourceText);
    if (!from || !until) return;
    this.set(extraction, 'dailyStartTime', from, sourceText);
    this.set(extraction, 'dailyEndTime', until, sourceText);
  }

  // The takeaway's message above the menu: "Get 15% off when you spend £25".
  private messages(promo: Json, page: LoadedPage, ctx: Ctx): OfferExtraction[] {
    const messages = Array.isArray(promo.discountMessage) ? promo.discountMessage : [];
    return [...new Set(messages.map(textOf))].filter(Boolean).flatMap((message) => {
      const extraction = this.offer(page, ctx, { headline: tidy(message), sourceText: message });
      if (!extraction) return [];
      const { minimumOrder, requiredSpend, collectionEligible, deliveryEligible } = extraction.offer;
      if ([minimumOrder, requiredSpend, collectionEligible, deliveryEligible].every((condition) => condition === undefined)) extraction.flags.push('conditions_unconfirmed');
      return [extraction];
    });
  }

  // "Free delivery: on all orders above £20".
  private freeDelivery(promo: Json, page: LoadedPage, ctx: Ctx): OfferExtraction[] {
    const minimum = positive(record(promo.freeDelivery).minValue);
    if (!minimum) return [];
    const sourceText = jsonSnippet(promo, ['freeDelivery']);
    const extraction = this.offer(page, ctx, { headline: `Free delivery on orders over ${pounds(minimum)}`, sourceText, worded: false });
    if (!extraction) return [];
    this.set(extraction, 'minimumOrder', minimum, sourceText);
    this.setOrderType(extraction, 'delivery', sourceText);
    return [extraction];
  }

  // "Spend at least £30 to get a free product": the customer picks one of the category's items.
  private freeProducts(categories: Json[], page: LoadedPage, ctx: Ctx): OfferExtraction[] {
    return categories.flatMap((category) => {
      const minimum = positive(category.minBasketValue);
      const items = records(category.menuItems).map((item) => tidy(item.title)).filter(Boolean).slice(0, MAX_PRODUCTS);
      const when = availabilityOf(category);
      if (category.isFreeItem !== true || !minimum || !items.length || !when.days.length) return [];
      const product = items.length === 1 ? items[0] : 'product';
      const sourceText = [jsonSnippet(category, ['title', 'isFreeItem', 'minBasketValue']), ...items, when.source].filter(Boolean).join(' · ');
      const extraction = this.offer(page, ctx, {
        headline: `Free ${product} on orders over ${pounds(minimum)}`,
        description: items.length > 1 ? `Choose from: ${items.join(', ')}` : undefined,
        benefitText: `Free item on orders over ${pounds(minimum)}`,
        sourceText,
        worded: false,
      });
      if (!extraction) return [];
      this.set(extraction, 'freeItem', items.length === 1 ? product : 'Product of your choice', sourceText);
      this.set(extraction, 'minimumOrder', minimum, sourceText);
      this.setAvailability(extraction, when, sourceText);
      return [extraction];
    });
  }

  // Categories the menu marks "20% discount": one offer for those with the same discount and the same conditions.
  private categoryDiscounts(categories: Json[], page: LoadedPage, ctx: Ctx): OfferExtraction[] {
    const groups = new Map<string, { percent: number; only?: 'collection' | 'delivery'; when: Availability; names: string[]; sources: string[] }>();
    for (const category of categories) {
      const name = tidy(category.title);
      const [shown, delivery, collection] = [category.discount, category.deliveryDiscount, category.takeawayDiscount].map(percentage);
      const percent = Math.max(shown, delivery, collection);
      const when = availabilityOf(category);
      if (category.isFreeItem === true || !name || !percent || !when.days.length) continue;
      // As the website words it: for one order type when only that one's discount is this large.
      const only = percent === shown || delivery === collection ? undefined : percent === delivery ? 'delivery' : 'collection';
      const key = [percent, only, when.source].join('|');
      const group = groups.get(key) ?? { percent, only, when, names: [], sources: [] };
      group.names.push(name);
      group.sources.push(jsonSnippet(category, DISCOUNT_KEYS));
      groups.set(key, group);
    }
    return [...groups.values()].flatMap(({ percent, only, when, names, sources }) => {
      const sourceText = [...sources, when.source].filter(Boolean).join(' · ');
      const named = names.length <= MAX_NAMED;
      const extraction = this.offer(page, ctx, {
        headline: `${percent}% off ${named ? names.join(', ') : `${names.length} menu categories`}`,
        description: named ? undefined : names.join(', '),
        sourceText,
        worded: false,
      });
      if (!extraction) return [];
      this.set(extraction, 'applicableProducts', names.slice(0, MAX_PRODUCTS), sourceText);
      if (only) this.setOrderType(extraction, only, sourceText);
      this.setAvailability(extraction, when, sourceText);
      return [extraction];
    });
  }

  // Deals the takeaway lists as menu items in an offers category ("Special Offers").
  private menuDeals(categories: Json[], page: LoadedPage, ctx: Ctx): OfferExtraction[] {
    const seen = new Set<string>();
    const out: OfferExtraction[] = [];
    for (const category of categories) {
      const heading = tidy(category.title);
      const when = availabilityOf(category);
      if (category.isFreeItem === true || !OFFER_CATEGORY.test(heading) || !when.days.length) continue;
      for (const item of records(category.menuItems)) {
        const name = tidy(item.title);
        const key = String(item.id ?? name);
        if (!name || seen.has(key)) continue;
        seen.add(key);
        const description = tidy(item.description);
        // An item in several sizes has a price for each instead: not one price the deal can be stated at.
        const price = positive(item.discountedPrice) ?? positive(item.price);
        const sourceText = [textOf(category.title), textOf(item.title), textOf(item.description), price ? `£${price.toFixed(2)}` : '', when.source].filter(Boolean).join(' · ');
        const input = { headline: dealTitle(name, description), description: [description, tidy(category.description)].filter(Boolean).join('. '), sourceText };
        // The item's own wording first ("Buy 1 Get 1 Free"); else the deal its price makes. "Any 2 large pizzas & free
        // bottle of drink" for £18.99 is that too: the drink isn't free on its own.
        const worded = this.offer(page, ctx, input);
        const extraction = worded && !(price && worded.offer.offerType === 'free_item') ? worded : price ? this.offer(page, ctx, { ...input, benefitText: dealBenefitText(name, description, price) }) : worded;
        if (!extraction) continue;
        const only = /\b(collection|delivery)\b/i.exec(heading)?.[1].toLowerCase() as 'collection' | 'delivery' | undefined;
        if (only) this.setOrderType(extraction, only, sourceText);
        this.setAvailability(extraction, when, sourceText);
        out.push(extraction);
      }
    }
    return out;
  }

  // The takeaway's details as the platform holds them, with the hours from the page's structured data.
  private businessOf(takeaway: Json, data: OrderYoyoData, page: LoadedPage): ExtractedBusiness {
    const url = page.finalUrl;
    const business: ExtractedBusiness = { branchPath: branchPathFor(takeaway, data) ?? '/', sourceUrl: url, website: `${new URL(url).origin}/`, evidence: {} };
    business.evidence.website = evidenceFor(url, url, 'html:page_origin');
    const set = (field: 'name' | 'address' | 'postcode' | 'town' | 'telephone', value: string | undefined, text: string) => {
      if (!value) return;
      business[field] = value;
      business.evidence[field] = evidenceFor(url, text, `provider:${this.id}@${this.version}:${field}`);
    };
    const name = tidy(takeaway.name);
    set('name', name, name);
    const addressText = textOf(takeaway.address);
    const address = addressFrom(addressText);
    set('address', address?.address, addressText);
    set('postcode', address?.postcode, addressText);
    set('town', address?.town, addressText);
    const phone = textOf(takeaway.phone);
    set('telephone', normaliseUkPhone(phone) ?? undefined, phone);

    const [structured] = data.takeaway ? businessesFromJsonLd(jsonLdNodes(page.$), page) : [];
    if (structured?.openingHours) {
      business.openingHours = structured.openingHours;
      business.evidence.openingHours = structured.evidence.openingHours;
    }
    return business;
  }
}

// A business with several takeaways has each at its own address; a single one is the website itself.
function branchPathFor(takeaway: Json, { takeaways }: OrderYoyoData): string | undefined {
  const slug = textOf(takeaway.slug);
  return takeaways.length > 1 && SLUG.test(slug) ? `/${slug}` : undefined;
}
