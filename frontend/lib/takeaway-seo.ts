import { fullAddress } from './directions';
import type { Business, Offer } from './types';

// What search engines, and their results, say about a takeaway and its offers. Made only from its listing.

// The longest an offer is written out in a title or description
const OFFER_MAX = 70;

/** "a takeaway", "a Pizza & Kebab takeaway", "an Indian takeaway". */
function kindOfTakeaway(business: Business): string {
  const cuisines = Array.isArray(business.categories)
    ? (business.categories as { name?: string }[]).map((c) => c?.name).filter(Boolean).slice(0, 2).join(' & ')
    : '';
  if (!cuisines) return 'a takeaway';
  return `${/^[aeiou]/i.test(cuisines) ? 'an' : 'a'} ${cuisines} takeaway`;
}

/**
 * "Apna Pizza, Birmingham", or "Apna Pizza in Birmingham" within a sentence; the name alone when there is no town, or
 * when it already says it ("Pizza Hub Birmingham").
 */
function takeawayPlace({ name, town }: Pick<Business, 'name' | 'town'>, joiner: ', ' | ' in ' = ', '): string {
  const place = town?.trim();
  return place && !name.toLowerCase().includes(place.toLowerCase()) ? `${name.trim()}${joiner}${place}` : name.trim();
}

export const takeawayTitle = (business: Business) => `${takeawayPlace(business)}: Offers & Deals`;

export const takeawayDescription = (business: Business) =>
  `See current offers from ${takeawayPlace(business, ' in ')}. Follow them for new deals and order direct from the takeaway.`;

/** The offer's title as part of a longer line: no closing full stop, and cut when the takeaway's name would be lost after it. */
function offerInBrief({ title }: Pick<Offer, 'title'>): string {
  const whole = title.trim();
  const text = (whole.length <= OFFER_MAX ? whole : whole.split(/[.!?]\s/)[0]).replace(/[\s.!]+$/, '');
  return text.length <= OFFER_MAX ? text : `${text.slice(0, OFFER_MAX - 1).replace(/[\s,;:.]+\S*$/, '')}…`;
}

const capitalised = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// The offer's takeaway, when the API sent it
type OfferedBy = Pick<Business, 'name' | 'town'> | null;
const UNNAMED = { name: 'a local takeaway' };

export const offerTitle = (offer: Pick<Offer, 'title'>, business: OfferedBy) => `${capitalised(offerInBrief(offer))} at ${takeawayPlace(business ?? UNNAMED)}`;

/** "Get 15% off at…", "Get any 2x pizzas at…"; "Spend over £20, get 10% off at…" already says what to do, so has no "Get". */
export function offerDescription(offer: Offer, business: OfferedBy): string {
  const brief = offerInBrief(offer);
  const deal = /^(get|buy|spend|order|save|enjoy|try|claim|grab|pay)\b/i.test(brief)
    ? capitalised(brief)
    : `Get ${brief.replace(/^(Any|Free|Up to|Half|All|A|An|The)\b/, (word) => word.toLowerCase())}`;
  return `${deal} at ${takeawayPlace(business ?? UNNAMED, ' in ')}. Check the terms and expiry date, then order direct.`;
}

/** "About" for a listing with no description of its own: what it is and where, and nothing we don't know. */
export function aboutTakeaway(business: Business): string {
  return `${business.name} is ${kindOfTakeaway(business)} at ${fullAddress(business)}.`;
}
