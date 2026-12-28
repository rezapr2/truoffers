import { fullAddress } from './directions';
import { takeawayPlace } from './offer-wording';
import type { Business } from './types';

// What search engines, and their results, say about a takeaway. Made only from its listing. For its offers, see
// lib/offer-wording.

/** "a takeaway", "a Pizza & Kebab takeaway", "an Indian takeaway". */
function kindOfTakeaway(business: Business): string {
  const cuisines = Array.isArray(business.categories)
    ? (business.categories as { name?: string }[]).map((c) => c?.name).filter(Boolean).slice(0, 2).join(' & ')
    : '';
  if (!cuisines) return 'a takeaway';
  return `${/^[aeiou]/i.test(cuisines) ? 'an' : 'a'} ${cuisines} takeaway`;
}

export const takeawayTitle = (business: Business) => `${takeawayPlace(business)}: Offers & Deals`;

export const takeawayDescription = (business: Business) =>
  `See current offers from ${takeawayPlace(business, ' in ')}. Follow them for new deals and order direct from the takeaway.`;

/** "About" for a listing with no description of its own: what it is and where, and nothing we don't know. */
export function aboutTakeaway(business: Business): string {
  return `${business.name} is ${kindOfTakeaway(business)} at ${fullAddress(business)}.`;
}
