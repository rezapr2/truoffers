'use client';

import { useEffect, useState } from 'react';
import { track } from './analytics';
import { api, ApiError } from './api';
import { locate, offersHrefFor, rememberPostcode, setLocation, type SavedLocation } from './location';
import { addRecentSearch } from './recent-searches';

// Finding a place, shared by the search box and the location selector: suggestions as you type, checking a typed
// postcode, and what choosing a place does. Each choice becomes the visitor's location and gives the offers page for it.

export interface Suggestions {
  postcodes: string[];
  towns: { name: string; area: string }[];
  takeaways: { name: string; slug: string; town?: string; area?: string }[];
}

/** A problem to show by the field, already worded for the visitor. */
export class PlaceError extends Error {}

// A whole postcode or district; anything starting like one (letters then a digit) is treated as a postcode
const FULL_POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i;
const OUTWARD_CODE = /^[A-Z]{1,2}\d[A-Z\d]?$/i;
const POSTCODE_START = /^[A-Z]{1,2}\d/i;

/** "LS6" rather than "LS6 1AA". */
export const isDistrict = (postcode: string) => OUTWARD_CODE.test(postcode);

export const suggest = (q: string, signal?: AbortSignal) => api<Suggestions>(`/search/suggest?q=${encodeURIComponent(q)}`, { signal });

/** Suggestions for what's typed, a moment after typing stops; null until they arrive. */
export function useSuggestions(text: string) {
  const [suggestions, setSuggestions] = useState<{ for: string; data: Suggestions } | null>(null);
  const q = text.trim();
  useEffect(() => {
    if (q.length < 2) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      suggest(q, ctrl.signal)
        .then((data) => setSuggestions({ for: q, data }))
        .catch(() => {});
    }, 180);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);
  return [suggestions?.for === q ? suggestions.data : null, setSuggestions] as const;
}

/** The postcode someone typed, checked and tidied; null when it isn't one (a name). Throws PlaceError if it's wrong. */
export async function checkPostcode(q: string): Promise<string | null> {
  if (!POSTCODE_START.test(q)) return null;
  if (!FULL_POSTCODE.test(q) && !OUTWARD_CODE.test(q)) {
    throw new PlaceError('That doesn’t look like a UK postcode. Try one like LS6 1AA, or just LS6.');
  }
  try {
    return (await locate({ postcode: q })).postcode;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) throw new PlaceError(`We couldn’t find ${q.toUpperCase()}. Check the postcode and try again.`);
    throw err;
  }
}

export function choosePostcode(postcode: string): string {
  const href = offersHrefFor({ label: postcode, postcode });
  rememberPostcode(postcode);
  addRecentSearch({ label: postcode, href, kind: 'postcode', postcode });
  track('postcode_search', { postcodeArea: postcode.split(' ')[0].toUpperCase() });
  return href;
}

export function chooseTown(town: { name: string; area: string }): string {
  const location: SavedLocation = { label: `${town.name} ${town.area}`, postcode: town.area };
  const href = offersHrefFor(location);
  setLocation(location);
  addRecentSearch({ label: town.name, href, kind: 'town', postcode: town.area });
  track('postcode_search', { postcodeArea: town.area, metadata: { town: town.name } });
  return href;
}

/** Asks the browser where the visitor is. Throws PlaceError when it can't or they say no. */
export async function chooseCurrentLocation(): Promise<string> {
  if (!navigator.geolocation) throw new PlaceError('Your browser can’t share your location. Enter a postcode instead.');
  const position = await new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 8000 });
  }).catch(() => {
    throw new PlaceError('We couldn’t get your location. Enter a postcode instead.');
  });
  const { latitude: lat, longitude: lng } = position.coords;
  const place = await locate({ lat, lng }).catch(() => null);
  const location: SavedLocation = { label: place?.label || 'Near you', area: place?.area, lat, lng };
  setLocation(location);
  track('postcode_search', { metadata: { method: 'geolocation' } });
  return offersHrefFor(location);
}
