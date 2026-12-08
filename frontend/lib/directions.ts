import type { Business } from './types';

type Place = Pick<Business, 'name' | 'address' | 'town' | 'postcode'>;

/** "12 Otley Road, Leeds, LS6 3HN". Imported addresses can already end with the town and postcode. */
export function fullAddress({ address, town, postcode }: Place): string {
  const squash = (s: string) => s.replace(/\s+/g, '').toLowerCase();
  const parts = address?.trim() ? [address.trim().replace(/,$/, '')] : [];
  for (const part of [town, postcode]) {
    if (part && !parts.some((p) => p.split(',').some((bit) => squash(bit).endsWith(squash(part))))) parts.push(part);
  }
  return parts.join(', ');
}

/**
 * Directions in Google Maps (the app, on phones that have it). By name and address rather than our coordinates:
 * Google knows the door, we only know the postcode.
 */
export function directionsUrl(place: Place): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${place.name}, ${fullAddress(place)}`)}`;
}
