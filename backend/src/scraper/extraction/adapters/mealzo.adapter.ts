import type { Cheerio, CheerioAPI } from 'cheerio';
import type { AnyNode, Element } from 'domhandler';
import { canonicalUkPostcode, normaliseUkPhone } from '../../../common/business-identity';
import { hostMatchesDomain } from '../../safety/url';
import type { AdapterMatchResult, DiscoveredPage, ExtractedBusiness, LoadedPage, OfferExtraction, PageRole, WebsiteContext } from '../adapter.types';
import { extractBusinessesFromHtml } from '../business-extractor';
import { referencedHosts } from '../embedded-data';
import { evidenceFor } from '../evidence';
import { pagePriority } from '../page-classifier';
import { collapse } from '../text';
import { Discovery, PageExtraction } from './builtin-adapter';
import { embeddedOffer, setEmbeddedField } from './embedded-offer';
import { branchPathOf, GenericHtmlAdapter } from './generic-html.adapter';
import { dealBenefitText, dealTitle, OFFER_CATEGORY } from './menu-deals';
import { PROVIDER_ADAPTER_PRIORITY } from './ordernest.adapter';

const MEALZO_ASSET_HOST = 'images.mealzo.co.uk';
const MAX_OFFERS = 30;
// Every Mealzo site signs its footer: "Copyright © Bitown pizza Stratford 2026 Powered by Mealzo".
const ATTRIBUTION = /\bpowered by\s+mealzo\b/i;
const COPYRIGHT_NAME = /©\s*(.{2,80}?)\s*\b20\d{2}\s+powered by\s+mealzo\b/i;
// Mealzo's own markup: the takeaway's uploads, and the items on its menu page.
const MEALZO_MARKUP = 'img[src*="/SiteContent/"], .productSection .productDiv';
const CONTINUES_TITLE = /^(?:on|off|for|with|when|over)\b/i;
const BLOCKS = 'p, div, li, h1, h2, h3, h4, h5, h6';

// The text of a block a person typed into the platform's editor, one sentence a line: "10% OFF" over "ONLINE ORDERS".
function linesOf($: CheerioAPI, node: Cheerio<AnyNode>): string[] {
  const copy = node.clone();
  copy.find('script, style').remove();
  copy.find('br').replaceWith('\n');
  copy.find(BLOCKS).each((_, el) => void $(el).prepend('\n').append('\n'));
  return copy
    .text()
    .split('\n')
    .map(collapse)
    .filter((line) => /[a-z0-9]/i.test(line));
}

const sentences = (lines: string[]) => lines.map((line) => line.replace(/[.\s]+$/, '')).join('. ');

/**
 * Code adapter for Mealzo, a white-label ordering platform (spec §2.3). Its client sites are rendered on the server:
 * a Deals page with a card for each discount the takeaway set up, and a menu page with its meal deals. This reads
 * those, never Mealzo's own marketplace (mealzo.co.uk), and runs only on websites whose Mealzo policy permits
 * crawling: the crawl gate enforces that.
 *
 * Takeaways also type a discount into banners on the homepage and above the menu ("Exclusive 10% Discount on All
 * Online Orders!"). Those state no conditions, so they are flagged for the reviewer, and dropped when the run also
 * finds the discount on the Deals page (mergeRunExtractions).
 */
export class MealzoAdapter extends GenericHtmlAdapter {
  readonly id: string = 'provider-mealzo';
  readonly name: string = 'Mealzo provider';
  readonly version: string = '1.0.0';
  readonly priority: number = PROVIDER_ADAPTER_PRIORITY;

  // Mealzo's signature (its footer, or an image from its host) and its own page structure together: an independent
  // takeaway that only links to its page on Mealzo's marketplace is not a Mealzo site.
  static recognises(page: LoadedPage): string[] {
    const { $ } = page;
    const signature: string[] = [];
    if (ATTRIBUTION.test(footerText($))) signature.push('footer "Powered by Mealzo"');
    if (referencedHosts($).some((h) => hostMatchesDomain(h, MEALZO_ASSET_HOST))) signature.push(`assets from ${MEALZO_ASSET_HOST}`);
    return signature.length && $(MEALZO_MARKUP).length ? [...signature, 'Mealzo page markup'] : [];
  }

  async canHandle(ctx: WebsiteContext): Promise<AdapterMatchResult> {
    const homepage = await ctx.loadPage(ctx.site.homepageUrl);
    if (!homepage) return { canHandle: false, score: 0, reasons: ['homepage unavailable'] };
    const reasons = MealzoAdapter.recognises(homepage);
    return reasons.length ? { canHandle: true, score: 100, reasons } : { canHandle: false, score: 0, reasons: ['not a Mealzo site'] };
  }

  // Mealzo's homepages link to one menu page as /Menu, /Menu/ and /menu#Pizzas, which its servers treat alike. Reading
  // it once is enough.
  async discover(ctx: WebsiteContext): Promise<Discovery> {
    const { pages, offsite } = await super.discover(ctx);
    const byPath = new Map<string, DiscoveredPage>();
    for (const page of pages) {
      const url = new URL(page.url);
      const key = `${url.pathname.toLowerCase().replace(/\/+$/, '')}${url.search}`;
      const first = byPath.get(key);
      if (!first) {
        byPath.set(key, page);
        continue;
      }
      const roles = [...new Set<PageRole>([...first.roles, ...page.roles])];
      byPath.set(key, { ...first, roles, priority: pagePriority(roles) });
    }
    return { pages: [...byPath.values()].sort((a, b) => b.priority - a.priority), offsite };
  }

  extractFromPage(page: LoadedPage, roles: PageRole[], ctx: Pick<WebsiteContext, 'checkedAt'>): PageExtraction {
    const offers = [...this.dealCards(page, roles, ctx), ...this.banners(page, roles, ctx), ...this.menuDeals(page, roles, ctx)].slice(0, MAX_OFFERS);
    return { businesses: this.businessOn(page, branchPathOf(page, roles) ?? '/'), offers };
  }

  // The Deals page: a card for each deal, with its name (h3), its wording (h5) and a "View Deal" button.
  private dealCards(page: LoadedPage, roles: PageRole[], ctx: Pick<WebsiteContext, 'checkedAt'>): OfferExtraction[] {
    const { $ } = page;
    const hasButton = (el: Element) =>
      $(el)
        .find('a')
        .toArray()
        .some((link) => /^view deal$/i.test(collapse($(link).text())));
    const seen = new Set<string>();
    const out: OfferExtraction[] = [];
    $('.mainContainer h3').each((_, node) => {
      const heading = $(node);
      // The card links as a whole and has its own link inside, which HTML parsers pull apart: so the card is the
      // smallest block around the name that holds its button, and no other deal's name.
      const card = heading.parentsUntil('.mainContainer', 'div').toArray().find(hasButton);
      if (!card || $(card).find('h3').length > 1) return;
      const name = collapse(heading.text());
      const lines = linesOf($, heading.nextAll('h5').first());
      const sourceText = [name, ...lines].filter(Boolean).join(' · ');
      if (!name || seen.has(sourceText)) return;
      seen.add(sourceText);
      const base = { page, roles, ctx, adapterId: this.id, adapterVersion: this.version, sourceText };
      // "10% Discount" over "On Online Orders" is one phrase: what the discount is on belongs in the title.
      const continues = CONTINUES_TITLE.test(lines[0] ?? '');
      const title = continues ? `${name} ${lines[0]}` : name;
      const description = sentences(continues ? lines.slice(1) : lines);
      // The deal's name says what it gives ("10% Discount"); else its wording does ("Weekend Special": "Get 20% off").
      const extraction =
        embeddedOffer({ ...base, headline: title, description }) ??
        (description ? embeddedOffer({ ...base, headline: dealTitle(title, lines[0]), benefitText: description }) : null);
      if (extraction) out.push(extraction);
    });
    return out;
  }

  // Discounts announced in the homepage's three columns and in the notice above the menu.
  private banners(page: LoadedPage, roles: PageRole[], ctx: Pick<WebsiteContext, 'checkedAt'>): OfferExtraction[] {
    const { $ } = page;
    const notices = $('.menubox p')
      .toArray()
      .filter((el) => $(el).closest('.promotionBox, .productSection, .reviewScore, form').length === 0);
    const seen = new Set<string>();
    const out: OfferExtraction[] = [];
    for (const node of [...$('.Announcement').toArray(), ...notices]) {
      const text = linesOf($, $(node)).join(' ');
      if (!text || text.length > 200 || seen.has(text)) continue;
      seen.add(text);
      const extraction = embeddedOffer({ page, roles, ctx, adapterId: this.id, adapterVersion: this.version, headline: text, sourceText: text });
      if (!extraction) continue;
      extraction.flags.push('conditions_unconfirmed');
      out.push(extraction);
    }
    return out;
  }

  // Deals the takeaway lists as menu items in an offers category ("Meal Deals").
  private menuDeals(page: LoadedPage, roles: PageRole[], ctx: Pick<WebsiteContext, 'checkedAt'>): OfferExtraction[] {
    const { $ } = page;
    const prefix = `provider:${this.id}@${this.version}`;
    const seen = new Set<string>();
    const out: OfferExtraction[] = [];
    for (const sectionNode of $('.productSection').toArray()) {
      const section = $(sectionNode);
      const heading = collapse(section.find('.categoryHeader').first().text());
      if (!OFFER_CATEGORY.test(heading)) continue;
      const categoryTerms = collapse(section.find('.CategoryDescription').first().text());
      for (const itemNode of section.find('.productDiv').toArray()) {
        const item = $(itemNode);
        const name = collapse(item.find('.productTitle').first().text());
        const key = item.attr('data-id') ?? item.find('[data-id]').first().attr('data-id') ?? name;
        if (!name || seen.has(key)) continue;
        seen.add(key);
        const description = collapse(item.find('.productdesc').first().text());
        // An item in several sizes has a price for each: not one price the deal can be stated at.
        const prices = item.find('.productPrice').toArray().map((el) => collapse($(el).text()));
        const price = prices.length === 1 ? Number(/^£\s?(\d+(?:\.\d{1,2})?)$/.exec(prices[0])?.[1]) : NaN;
        const sourceText = [heading, name, description, categoryTerms, prices.length === 1 ? prices[0] : ''].filter(Boolean).join(' · ');
        const input = {
          page,
          roles,
          ctx,
          adapterId: this.id,
          adapterVersion: this.version,
          headline: dealTitle(name, description),
          description: [description, categoryTerms].filter(Boolean).join('. '),
          sourceText,
        };
        // The item's own wording first ("Buy 1 Get 1 Free"); else the deal its price makes. "Any 2 Special Pizzas" often
        // has no description: its name is then what says how many.
        const extraction =
          embeddedOffer(input) ?? (price > 0 ? embeddedOffer({ ...input, benefitText: dealBenefitText(name, description || name, price) }) : null);
        if (!extraction) continue;
        const only = /\b(collection|delivery)\b/i.exec(heading)?.[1].toLowerCase();
        if (only) {
          setEmbeddedField(extraction, 'collectionEligible', only === 'collection', sourceText, prefix);
          setEmbeddedField(extraction, 'deliveryEligible', only === 'delivery', sourceText, prefix);
        }
        out.push(extraction);
      }
    }
    return out;
  }

  /**
   * The takeaway's details as Mealzo lays them out: its name in the footer, and its address and phone under "Postal
   * Address" on the Contact and Deals pages. These take precedence over what the generic reader guesses from the
   * same pages, whose titles are written for search engines and whose text also gives the payment company's phone.
   */
  private businessOn(page: LoadedPage, branchPath: string): ExtractedBusiness[] {
    const { $ } = page;
    const url = page.finalUrl;
    const [generic] = extractBusinessesFromHtml(page, { branchPath });
    const business: ExtractedBusiness =
      generic && generic.branchPath === branchPath ? generic : { branchPath, sourceUrl: url, website: `${new URL(url).origin}/`, evidence: {} };
    if (!business.evidence.website && business.website) business.evidence.website = evidenceFor(url, url, 'html:page_origin');
    const cite = (field: string, text: string) => {
      business.evidence[field] = evidenceFor(url, text, `provider:${this.id}@${this.version}:${field}`);
    };

    const footer = footerText($);
    const name = collapse(COPYRIGHT_NAME.exec(footer)?.[1] ?? '');
    if (name) {
      business.name = name;
      cite('name', COPYRIGHT_NAME.exec(footer)![0]);
    }

    const block = postalAddress($);
    if (block) {
      const text = block.lines.join(', ');
      for (const field of ['address', 'postcode', 'town', 'telephone'] as const) {
        delete business[field];
        delete business.evidence[field];
        if (!block[field]) continue;
        business[field] = block[field];
        cite(field, text);
      }
    }
    return business.name || business.telephone || business.postcode ? [business] : [];
  }
}

function footerText($: CheerioAPI): string {
  const footer = $('footer, .c-footer, .footerbg').text();
  return collapse(footer || $('body').text().slice(-2000));
}

interface PostalAddress {
  lines: string[];
  address?: string;
  postcode: string;
  town?: string;
  telephone?: string;
}

// "Postal Address", then a line each: street, two more the takeaway may leave empty, town, postcode, phone.
function postalAddress($: CheerioAPI): PostalAddress | null {
  const heading = $('h1, h2, h3')
    .filter((_, el) => /^postal address$/i.test(collapse($(el).text())))
    .first();
  if (!heading.length) return null;
  const lines = heading
    .nextUntil('div')
    .toArray()
    .map((el: Element) => collapse($(el).text()))
    .filter(Boolean);
  const at = lines.findIndex((line) => canonicalUkPostcode(line));
  if (at < 0) return null;
  const before = lines.slice(0, at);
  const town = before.length > 1 && /^[A-Za-z' -]{2,40}$/.test(before[before.length - 1]) ? before[before.length - 1] : undefined;
  const phone = lines.slice(at + 1).map((line) => normaliseUkPhone(line)).find(Boolean);
  return { lines, address: before.join(', ') || undefined, postcode: canonicalUkPostcode(lines[at])!, town, telephone: phone ?? undefined };
}
