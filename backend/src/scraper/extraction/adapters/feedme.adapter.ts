import type { Cheerio, CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';
import { normaliseUkPhone } from '../../../common/business-identity';
import { DAYS, parseDay, WeekHours } from '../../../opening-hours/opening-hours';
import { hostMatchesDomain } from '../../safety/url';
import type { AdapterMatchResult, ExtractedBusiness, LoadedPage, OfferExtraction, PageRole, WebsiteContext } from '../adapter.types';
import { addressFrom, extractBusinessesFromHtml } from '../business-extractor';
import { referencedHosts } from '../embedded-data';
import { evidenceFor } from '../evidence';
import { collapse } from '../text';
import { PageExtraction } from './builtin-adapter';
import { embeddedOffer, setEmbeddedField } from './embedded-offer';
import { branchPathOf, GenericHtmlAdapter } from './generic-html.adapter';
import { dealBenefitText, dealTitle, OFFER_CATEGORY } from './menu-deals';
import { PROVIDER_ADAPTER_PRIORITY } from './ordernest.adapter';

const FEEDME_DOMAIN = 'feedmeonline.co.uk';
const MAX_OFFERS = 30;
// As the general hours reader: fewer days is half a list.
const MIN_DAYS = 5;
// A takeaway's menu on a FeedMeOnline site: /takeaways/<town>/<postcode district>/<slug>/menu.
const TAKEAWAY_MENU_PATH = /^\/takeaways\/[^/]+\/[^/]*\/[^/]+\/menu\/?$/i;
// The platform's directory, which every FeedMeOnline site serves: other takeaways' pages and postcode searches.
const DIRECTORY_PATH = /^\/(?:takeaways|search)(?:\/|$)/i;
// FeedMeOnline's own markup: the offers ribbon, the shop header of a menu page, and its menu items.
const FEEDME_MARKUP = '.offers-ribbon .offer, #shopHeaderContainer, .menuSection .menuSectionItem[data-name]';

// The <p> after a contact block heading such as "Location:" on a FeedMeOnline homepage.
function labelled($: CheerioAPI, label: RegExp): Cheerio<Element> | undefined {
  const heading = $('h4')
    .filter((_, el) => label.test(collapse($(el).text())))
    .first();
  return heading.length ? heading.nextAll('p').first() : undefined;
}

/**
 * "<b>Monday</b>: 12:00 - 01:00<br>…", one line a day. FeedMeOnline writes the hours from its own system on the
 * 24-hour clock, so "12:00 - 03:00" is read as noon to 3am; the general reader leaves a range that long alone,
 * since in a takeaway's own wording "12" might not mean noon.
 */
function weekHours(block: Cheerio<Element>): { hours: WeekHours; text: string } | null {
  const copy = block.clone();
  copy.find('br').replaceWith('\n');
  const lines = copy.text().split('\n').map(collapse).filter(Boolean);
  const hours: WeekHours = {};
  for (const line of lines) {
    const m = /^([a-z]+)\s*:\s*(.+)$/i.exec(line);
    const day = m ? DAYS.find((d) => d === m[1].toLowerCase()) : undefined;
    const value = day ? parseDay(m![2], 'clock') : null;
    if (day && value) hours[day] = value;
  }
  return Object.keys(hours).length >= MIN_DAYS ? { hours, text: lines.join('; ') } : null;
}

/**
 * Code adapter for FeedMeOnline, a white-label ordering platform (spec §2.3). Its client sites are rendered on the
 * server: the homepage and the takeaway's menu page (/takeaways/<town>/<district>/<slug>/menu) carry an offers
 * ribbon, the menu page a discount badge and the menu itself. This reads those, never FeedMeOnline's API, and runs
 * only on websites whose FeedMeOnline policy permits crawling: the crawl gate enforces that.
 *
 * Every FeedMeOnline site also serves the platform's whole directory of takeaways under the same paths, and its
 * sitemap lists it, so only the menu page the takeaway's homepage links to is read: the directory's pages a sitemap
 * lists are refused (acceptsSitemapPage).
 *
 * The pages carry no structured data, and their other text (reviews, "4 free toppings") reads as false offers, so
 * nothing is taken from visible text outside the ribbon, the badge and the menu's offer categories.
 */
export class FeedMeAdapter extends GenericHtmlAdapter {
  readonly id: string = 'provider-feedme';
  readonly name: string = 'FeedMeOnline provider';
  readonly version: string = '1.0.0';
  readonly priority: number = PROVIDER_ADAPTER_PRIORITY;

  // An asset served by FeedMeOnline and FeedMeOnline's own page structure: an independent takeaway that only links
  // to the platform, or shows one of its images, is not a FeedMeOnline site.
  static recognises(page: LoadedPage): string[] {
    const host = referencedHosts(page.$).find((h) => hostMatchesDomain(h, FEEDME_DOMAIN));
    if (!host) return [];
    if (page.$(FEEDME_MARKUP).length > 0) return [`assets from ${host}`, 'FeedMeOnline offers or menu markup'];
    const menuLink = page
      .$('a[href]')
      .toArray()
      .some((el) => {
        try {
          const url = new URL(page.$(el).attr('href')!, page.finalUrl);
          return url.host === new URL(page.finalUrl).host && TAKEAWAY_MENU_PATH.test(url.pathname);
        } catch {
          return false;
        }
      });
    return menuLink ? [`assets from ${host}`, 'links to its FeedMeOnline menu page'] : [];
  }

  async canHandle(ctx: WebsiteContext): Promise<AdapterMatchResult> {
    const homepage = await ctx.loadPage(ctx.site.homepageUrl);
    if (!homepage) return { canHandle: false, score: 0, reasons: ['homepage unavailable'] };
    const reasons = FeedMeAdapter.recognises(homepage);
    return reasons.length ? { canHandle: true, score: 100, reasons } : { canHandle: false, score: 0, reasons: ['not a FeedMeOnline site'] };
  }

  // The site's sitemap lists the platform's whole directory (/takeaways/…, /search/…) under the takeaway's own domain.
  // Its own menu comes from the homepage's link instead.
  acceptsSitemapPage(url: URL): boolean {
    return !DIRECTORY_PATH.test(url.pathname);
  }

  extractFromPage(page: LoadedPage, roles: PageRole[], ctx: Pick<WebsiteContext, 'checkedAt'>): PageExtraction {
    const ribbon = this.ribbonOffers(page, roles, ctx);
    // The badge sums up the ribbon ("Save Up to 30%"), so it is an offer of its own only when there is no ribbon.
    const badge = ribbon.length ? [] : this.discountBadge(page, roles, ctx);
    const offers = [...ribbon, ...badge, ...this.menuDeals(page, roles, ctx)].slice(0, MAX_OFFERS);
    return { businesses: this.businessOn(page, branchPathOf(page, roles) ?? '/'), offers };
  }

  private method(field: string): string {
    return `provider:${this.id}@${this.version}:${field}`;
  }

  // The offers ribbon: title, conditions, minimum spend and order types, as the takeaway set them up.
  private ribbonOffers(page: LoadedPage, roles: PageRole[], ctx: Pick<WebsiteContext, 'checkedAt'>): OfferExtraction[] {
    const { $ } = page;
    const prefix = `provider:${this.id}@${this.version}`;
    const seen = new Set<string>();
    const out: OfferExtraction[] = [];
    $('.offers-ribbon .offer').each((_, node) => {
      const offer = $(node);
      const title = collapse(offer.find('.title').first().text());
      // FeedMeOnline's script repeats ribbon entries to make its carousel loop.
      if (!title || seen.has(title)) return;
      seen.add(title);
      const tagLine = collapse(offer.find('.tag-line').first().text());
      const minSpend = collapse(offer.find('.min-spend').first().text());
      const labels = offer.find('.offer-label').toArray();
      const labelTexts = labels.map((el) => collapse($(el).text())).filter(Boolean);
      const sourceText = [title, tagLine, minSpend, ...labelTexts].filter(Boolean).join(' · ');
      const extraction = embeddedOffer({
        page,
        roles,
        ctx,
        adapterId: this.id,
        adapterVersion: this.version,
        headline: title,
        description: [tagLine, minSpend, ...labelTexts].filter(Boolean).join('. '),
        sourceText,
      });
      if (!extraction) return;
      const orderTypes = labels
        .filter((el) => $(el).hasClass('delivery-method'))
        .map((el) => collapse($(el).text()))
        .join(' ');
      const collection = /\bcollection\b/i.test(orderTypes);
      const delivery = /\bdelivery\b/i.test(orderTypes);
      if (collection || delivery) {
        setEmbeddedField(extraction, 'collectionEligible', collection, sourceText, prefix);
        setEmbeddedField(extraction, 'deliveryEligible', delivery, sourceText, prefix);
      }
      out.push(extraction);
    });
    return out;
  }

  // "Save 20%" beside the takeaway's name: the platform states no conditions for it, so the reviewer checks them.
  private discountBadge(page: LoadedPage, roles: PageRole[], ctx: Pick<WebsiteContext, 'checkedAt'>): OfferExtraction[] {
    const badge = collapse(page.$('#shopHeaderContainer .tag--discount').first().text());
    if (!badge) return [];
    const extraction = embeddedOffer({ page, roles, ctx, adapterId: this.id, adapterVersion: this.version, headline: badge, sourceText: badge });
    if (!extraction) return [];
    extraction.flags.push('conditions_unconfirmed');
    return [extraction];
  }

  // Deals the takeaway lists as menu items in an offers category ("Meal Deals", "Collection Offers", "Pizza Deals").
  private menuDeals(page: LoadedPage, roles: PageRole[], ctx: Pick<WebsiteContext, 'checkedAt'>): OfferExtraction[] {
    const { $ } = page;
    const prefix = `provider:${this.id}@${this.version}`;
    const seen = new Set<string>();
    const out: OfferExtraction[] = [];
    for (const sectionNode of $('.menuSection').toArray()) {
      const section = $(sectionNode);
      const heading = collapse(section.find('.menuSectionTitleText').first().text());
      if (!OFFER_CATEGORY.test(heading)) continue;
      const sectionTags = section.find('.menuSectionTitleTags .tag-container');
      for (const itemNode of section.find('.menuSectionItem').toArray()) {
        if (out.length >= MAX_OFFERS) return out;
        const item = $(itemNode);
        const name = collapse(item.attr('data-name') ?? item.find('.menuSectionItemTitle').first().text());
        const key = item.attr('data-id') ?? name;
        if (!name || seen.has(key)) continue;
        seen.add(key);
        // The item's own tags; the menu repeats them in a container for phones.
        const tags = item.find('.menuSectionItemData .tag-container');
        if (tags.filter('.item-unavailable').length) continue;

        const description = collapse(item.find('.menuSectionItemDescription').first().text());
        const priceText = collapse(item.find('.menuSectionItemPrice').first().text());
        const price = Number(item.attr('data-price'));
        // A sized item shows "from £4.99": not one price the deal can be stated at.
        const fixedPrice = price > 0 && !/^from\b/i.test(priceText) ? price : undefined;
        const sourceText = [heading, name, description, priceText].filter(Boolean).join(' · ');
        const input = { page, roles, ctx, adapterId: this.id, adapterVersion: this.version, headline: dealTitle(name, description), description, sourceText };
        // The item's own wording first ("Buy 1 Get 1 Free"); else the deal its price makes.
        const extraction =
          embeddedOffer(input) ?? (fixedPrice ? embeddedOffer({ ...input, benefitText: dealBenefitText(name, description, fixedPrice) }) : null);
        if (!extraction) continue;

        const collectionOnly = tags.filter('.collection-only').length > 0 || sectionTags.filter('.collection-only').length > 0 || /\bcollection\b/i.test(heading);
        const deliveryOnly = !collectionOnly && (tags.filter('.delivery-only').length > 0 || sectionTags.filter('.delivery-only').length > 0);
        if (collectionOnly || deliveryOnly) {
          const tagged = `${sourceText} · tagged ${collectionOnly ? 'collection-only' : 'delivery-only'}`;
          setEmbeddedField(extraction, 'collectionEligible', collectionOnly, tagged, prefix);
          setEmbeddedField(extraction, 'deliveryEligible', deliveryOnly, tagged, prefix);
        }
        out.push(extraction);
      }
    }
    return out;
  }

  /**
   * The takeaway's details as FeedMeOnline lays them out: the menu page's shop header (name, address) and the
   * homepage's header and contact block (name, address, phone, opening hours). These take precedence over what the
   * generic reader guesses from the same pages, which picks up the badge as part of the address.
   */
  private businessOn(page: LoadedPage, branchPath: string): ExtractedBusiness[] {
    const { $ } = page;
    const url = page.finalUrl;
    const [generic] = extractBusinessesFromHtml(page, { branchPath });
    const business: ExtractedBusiness =
      generic && generic.branchPath === branchPath ? generic : { branchPath, sourceUrl: url, website: `${new URL(url).origin}/`, evidence: {} };
    if (!business.evidence.website && business.website) business.evidence.website = evidenceFor(url, url, 'html:page_origin');
    const cite = (field: string, text: string) => {
      business.evidence[field] = evidenceFor(url, text, this.method(field));
    };

    const shopHeader = $('#shopHeaderContainer .address').first();
    const nameNode = shopHeader.length ? shopHeader.find('h1').first() : $('#header h1.logo').first();
    const name = collapse(nameNode.text());
    if (name && name.length <= 80) {
      business.name = name;
      cite('name', name);
    }

    const addressNode = shopHeader.length ? shopHeader.find('h1').first().nextAll('p').first() : labelled($, /^location:?$/i);
    const addressText = collapse(addressNode?.text() ?? '');
    const address = addressText ? addressFrom(addressText) : null;
    if (address) {
      business.address = address.address;
      business.postcode = address.postcode;
      cite('address', addressText);
      cite('postcode', addressText);
      if (address.town) {
        business.town = address.town;
        cite('town', addressText);
      }
    }

    const phoneText = collapse(labelled($, /^contact:?$/i)?.text() ?? '');
    const phone = normaliseUkPhone(phoneText);
    if (phone) {
      business.telephone = phone;
      cite('telephone', phoneText);
    }

    // "Open Hours", not the "Delivery Hours" beside them.
    const hoursNode = labelled($, /^open(?:ing)? hours:?$/i);
    const hours = hoursNode?.length ? weekHours(hoursNode) : null;
    if (hours) {
      business.openingHours = hours.hours;
      cite('openingHours', hours.text);
    }

    return business.name || business.telephone || business.postcode ? [business] : [];
  }
}
