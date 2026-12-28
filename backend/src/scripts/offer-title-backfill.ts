import { DiscountType, OfferStatus, PUBLIC_OFFER_STATUSES } from '../common/enums';
import { findMaxDiscount, FREE_ITEM_UNNAMED, isUnnamedFreebie, offerItemOf, ORIGINAL_TEXT_MAX, saysUpTo } from '../common/offer-item';
import type { Offer } from '../schemas/offer.schema';
import type { ExtractedOfferCandidate } from '../schemas/extracted-offer-candidate.schema';
import type { ExtractedOffer } from '../scraper/extraction/adapter.types';
import { hasUnnamedFreebie } from '../scraper/lifecycle/offer-mapping';

/*
 * The fields offers from before titles were built automatically don't have (migrate-mvp.ts, step 9c). Read only from
 * what is stored of each offer; whatever isn't stated stays unset.
 */

type Stored<T> = Partial<Omit<T, '_id' | 'candidateRef'>> & Record<string, unknown>;

// An excerpt that is the platform's data ("{"type":"PERCENTAGE",...}") rather than words
const isData = (excerpt: string) => /^\s*[[{]/.test(excerpt);

/** Its title and description, once each: a menu deal's title is often its description, or as much of it as fits. */
function wordsOf({ title = '', description = '' }: Stored<Offer>): string {
  const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9£%]+/g, ' ').trim();
  if (!plain(description) || plain(title).includes(plain(description))) return title.trim();
  return plain(description).startsWith(plain(title)) ? description.trim() : `${title.trim()}\n${description.trim()}`;
}

function originalTextOf(offer: Stored<Offer>): string | undefined {
  const words = wordsOf(offer);
  if (offer.origin !== 'scraper') return words;
  const excerpt = offer.sources?.[0]?.excerpt ?? '';
  if (excerpt.trim() && !isData(excerpt)) return excerpt.split(' · ').join('\n');
  // Foodhub holds its store discounts as numbers: "15% off orders over £20" is the import robot's wording, not the
  // website's. Its menu deals are worded.
  if (offer.adapterId === 'provider-foodhub' && (excerpt ? /"min_order"/.test(excerpt) : /^(?:(?:£?[\d.]+%?) off(?: (?:collection |delivery )?orders\b.*)?|free gift on .*)$/i.test(offer.title ?? ''))) return undefined;
  return words;
}

function valueUnitOf(offer: Stored<Offer>, candidate: Stored<ExtractedOfferCandidate> | null): 'percent' | 'pounds' | undefined {
  switch (offer.discountType) {
    case DiscountType.PERCENT:
      return 'percent';
    case DiscountType.FIXED:
      return 'pounds';
    case DiscountType.COLLECTION_DISCOUNT:
    case DiscountType.DELIVERY_DISCOUNT: {
      if (candidate?.discountPercentage) return 'percent';
      if (candidate?.discountAmount) return 'pounds';
      // The label the robot gave it: "15% collect", "£2 delivery"
      const label = offer.displayLabel ?? '';
      return /^\s*\d+(?:\.\d+)?\s?%/.test(label) ? 'percent' : /^\s*£/.test(label) ? 'pounds' : undefined;
    }
    default:
      return undefined;
  }
}

function orderTypesOf(offer: Stored<Offer>, candidate: Stored<ExtractedOfferCandidate> | null): ('collection' | 'delivery')[] | undefined {
  const other = { collection: 'delivery', delivery: 'collection' } as const;
  // Both flags are on when nothing was said, so "on" alone means nothing. One that is off was said, and a deal from
  // Foodbell always says.
  const stated = (type: 'collection' | 'delivery') =>
    offer[type] !== false &&
    (offer[other[type]] === false ||
      !!(offer.external as { provider?: string } | undefined)?.provider ||
      (candidate ? candidate[`${type}Eligible`] === true : !!(offer.evidence as Record<string, unknown> | undefined)?.[`${type}Eligible`]));
  const types = (['collection', 'delivery'] as const).filter(stated);
  return types.length ? types : undefined;
}

export function titleBackfillOf(rawOffer: Record<string, unknown>, rawCandidate: Record<string, unknown> | null): Record<string, unknown> {
  const offer = rawOffer as Stored<Offer>;
  const candidate = rawCandidate as Stored<ExtractedOfferCandidate> | null;
  if (!offer.title || !offer.discountType) return {};
  const valueUnit = valueUnitOf(offer, candidate);
  const item = offerItemOf({ discountType: offer.discountType, title: offer.title, freeItem: offer.freeItem, applicableProducts: offer.applicableProducts, promotionalPrice: offer.promotionalPrice });
  const live = [...PUBLIC_OFFER_STATUSES, OfferStatus.SCHEDULED].includes(offer.status as OfferStatus);
  const flags = offer.moderationFlags ?? [];
  const fields: Record<string, unknown> = {
    originalText: originalTextOf(offer)?.slice(0, ORIGINAL_TEXT_MAX),
    item,
    valueUnit,
    upTo: valueUnit && saysUpTo(offer.title) ? true : undefined,
    maxDiscount: valueUnit === 'percent' ? findMaxDiscount(offer.terms)?.value : undefined,
    orderTypes: orderTypesOf(offer, candidate),
    moderationFlags: live && isUnnamedFreebie({ discountType: offer.discountType, item }) && !flags.includes(FREE_ITEM_UNNAMED) ? [...flags, FREE_ITEM_UNNAMED] : undefined,
  };
  // Never over something already there
  return Object.fromEntries(Object.entries(fields).filter(([field, value]) => value !== undefined && (field === 'moderationFlags' || rawOffer[field] === undefined || rawOffer[field] === null)));
}

/** The flags of a find still waiting for review that doesn't say what is free, or null when they needn't change. */
export function unnamedCandidateFlags(candidate: Record<string, unknown>): string[] | null {
  const flags = (candidate.flags as string[] | undefined) ?? [];
  return !flags.includes(FREE_ITEM_UNNAMED) && hasUnnamedFreebie(candidate as unknown as ExtractedOffer) ? [...flags, FREE_ITEM_UNNAMED] : null;
}
