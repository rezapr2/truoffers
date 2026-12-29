import type { Business } from './types';
import { fullAddress } from './takeaway-wording';

type Place = Pick<Business, 'name' | 'address' | 'town' | 'city' | 'postcode'>;

/**
 * Directions in Google Maps (the app, on phones that have it). By name and address rather than our coordinates:
 * Google knows the door, we only know the postcode.
 */
export function directionsUrl(place: Place): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${place.name}, ${fullAddress(place)}`)}`;
}

/**
 * The takeaway on Google Maps, where its reviews are (the app, on phones that have it). By its Google place when the
 * review sync found one, so a namesake down the road can't come up first; otherwise by name and address.
 */
export function googleReviewsUrl(place: Place & Pick<Business, 'googlePlaceId'>): string {
  const query = encodeURIComponent(`${place.name}, ${fullAddress(place)}`);
  const id = place.googlePlaceId ? `&query_place_id=${encodeURIComponent(place.googlePlaceId)}` : '';
  return `https://www.google.com/maps/search/?api=1&query=${query}${id}`;
}
