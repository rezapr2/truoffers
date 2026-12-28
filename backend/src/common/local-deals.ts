import type { GeoPoint } from '../schemas/business.schema';
import { geocodePostcode } from './postcode.util';

/** Nobody gets more local-deal alerts than this in any 7 days, from all takeaways together. */
export const LOCAL_DEALS_PER_WEEK = 2;

/**
 * Where a customer's "local deals" are measured from: their postcode, rounded to 2 decimal places (about 1 km), like
 * the app's phones. Null when the postcode can't be found.
 */
export async function localDealsPoint(postcode: string): Promise<GeoPoint | null> {
  const place = await geocodePostcode(postcode);
  if (!place) return null;
  const round = (degrees: number) => Math.round(degrees * 100) / 100;
  return { type: 'Point', coordinates: [round(place.lng), round(place.lat)] };
}
