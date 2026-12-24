import { canonicalUkPostcode, normaliseUkPhone } from '../common/business-identity';
import { namesMatch } from '../hygiene/fhrs.service';
import { similarName } from '../hygiene/hygiene-match';

export interface TakeawayDetails {
  name?: string | null;
  postcode?: string | null;
  // The shop line, not the owner's own number
  phone?: string | null;
}

/**
 * Whether two sets of details describe the same shop: the same postcode, and a very similar name, or a roughly similar
 * one on the same phone line. The phone alone is not enough: one kitchen often trades under several names. Used where
 * nobody looks at the match before it counts, so a doubt is a no.
 */
export function sameTakeaway(a: TakeawayDetails, b: TakeawayDetails): boolean {
  const postcode = canonicalUkPostcode(a.postcode);
  if (!postcode || postcode !== canonicalUkPostcode(b.postcode)) return false;
  if (!a.name || !b.name) return false;
  if (similarName(a.name, b.name)) return true;
  const phone = normaliseUkPhone(a.phone);
  return !!phone && phone === normaliseUkPhone(b.phone) && namesMatch(a.name, b.name);
}
