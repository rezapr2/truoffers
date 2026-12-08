import type { Business } from './types';

type Place = Pick<Business, 'name' | 'address' | 'town' | 'postcode'>;

/**
 * "12 Otley Road, Leeds, LS6 3HN". Imported addresses can already end with the town and postcode, or repeat the town
 * ("40 Horsefair, birmingham, Birmingham").
 */
export function fullAddress({ address, town, postcode }: Place): string {
  const squash = (s: string) => s.replace(/\s+/g, '').toLowerCase();
  const bits = (address ?? '').split(',').map((bit) => bit.trim()).filter(Boolean);
  const parts = bits.filter((bit, i) => !bits.slice(i + 1).some((later) => squash(later) === squash(bit)));
  for (const part of [town, postcode]) {
    // "Leeds LS6 3HN" in one piece has the town too
    if (part && !parts.some((p) => [part, part + postcode].some((end) => squash(p).endsWith(squash(end))))) parts.push(part);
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
