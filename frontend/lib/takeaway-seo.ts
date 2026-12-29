import { takeawayPlace } from './offer-wording';
import type { Business } from './types';

// What search results say about a takeaway. Made only from its listing. For its offers, see lib/offer-wording; for its
// intro and address, lib/takeaway-wording.

export const takeawayTitle = (business: Business) => `${takeawayPlace(business)}: Offers & Deals`;

export const takeawayDescription = (business: Business) =>
  `See current offers from ${takeawayPlace(business, ' in ')}. Follow them for new deals and order direct from the takeaway.`;
