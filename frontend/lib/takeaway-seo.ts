import { fullAddress } from './directions';
import { priceText, shownPrice } from './offer-display';
import type { Business, Offer } from './types';

// What search engines, and their results, say about a takeaway. Made only from its listing.

// Google shows roughly this much of a description
const DESCRIPTION_MAX = 160;

/** "a takeaway", "a Pizza & Kebab takeaway", "an Indian takeaway". */
function kindOfTakeaway(business: Business): string {
  const cuisines = Array.isArray(business.categories)
    ? (business.categories as { name?: string }[]).map((c) => c?.name).filter(Boolean).slice(0, 2).join(' & ')
    : '';
  if (!cuisines) return 'a takeaway';
  return `${/^[aeiou]/i.test(cuisines) ? 'an' : 'a'} ${cuisines} takeaway`;
}

/** "Apna Pizza, Birmingham"; the name alone when it already says the town ("Pizza Hub Birmingham"). */
export function takeawayPlace({ name, town }: Pick<Business, 'name' | 'town'>): string {
  const place = town?.trim();
  return place && !name.toLowerCase().includes(place.toLowerCase()) ? `${name}, ${place}` : name;
}

/** An offer in a few words, with its price unless the title says it: "2x Regular Pizzas (£7.99)". */
function offerInBrief(offer: Offer): string {
  const title = offer.title.trim().replace(/[.!]+$/, '');
  const price = shownPrice({ ...offer, displayLabel: title });
  return price === undefined ? title : `${title} (${priceText(price)})`;
}

/**
 * The text under the link in search results: the takeaway's own offers first, as many as fit whole, since they are what
 * someone searching for its name can't see elsewhere.
 */
export function takeawayDescription(business: Business, offers: Offer[]): string {
  const place = takeawayPlace(business);
  if (offers.length === 0) {
    return clip(`Offers, menu and opening hours for ${place}, ${kindOfTakeaway(business)}. Follow it to hear about new deals, and order direct.`);
  }
  const lead = `${offers.length} live offer${offers.length === 1 ? '' : 's'} from ${place}: `;
  let text = `${lead}${offerInBrief(offers[0])}`;
  for (const offer of offers.slice(1)) {
    const longer = `${text}; ${offerInBrief(offer)}`;
    if (longer.length >= DESCRIPTION_MAX) break;
    text = longer;
  }
  const withEnd = `${text}. Order direct, no marketplace mark-ups.`;
  return withEnd.length <= DESCRIPTION_MAX ? withEnd : clip(`${text}.`);
}

/** Cut at a word, with an ellipsis, when it is too long to be shown whole. */
function clip(text: string): string {
  return text.length <= DESCRIPTION_MAX ? text : `${text.slice(0, DESCRIPTION_MAX - 1).replace(/[\s,;:.]+\S*$/, '')}…`;
}

/** "About" for a listing with no description of its own: what it is and where, and nothing we don't know. */
export function aboutTakeaway(business: Business): string {
  return `${business.name} is ${kindOfTakeaway(business)} at ${fullAddress(business)}.`;
}
