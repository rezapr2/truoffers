'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { api } from './api';
// The same location for pages rendered on the server (the takeaway directory): read with lib/server-location
import { LOCATION_COOKIE } from './location-cookie';

/** Where the visitor is looking for offers: shown in the header's location pill, kept in this browser. */
export interface SavedLocation {
  label: string;
  postcode?: string;
  // The district for a position from "use my location", so pages that work by postcode can still use it
  area?: string;
  lat?: number;
  lng?: number;
}

interface Place {
  postcode: string;
  area: string;
  town?: string;
  label: string;
  lat: number;
  lng: number;
}

const KEY = 'truoffers_location';
const EVENT = 'truoffers-location';

export function setLocation(location: SavedLocation | null) {
  try {
    if (location) localStorage.setItem(KEY, JSON.stringify(location));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable: the pill just shows "Set location" */
  }
  const near = location?.postcode ?? location?.area;
  document.cookie = near
    ? `${LOCATION_COOKIE}=${encodeURIComponent(JSON.stringify({ label: location!.label, near }))}; path=/; max-age=${365 * 24 * 3600}; samesite=lax`
    : `${LOCATION_COOKIE}=; path=/; max-age=0; samesite=lax`;
  window.dispatchEvent(new Event(EVENT));
}

function read(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  // Another tab changed it
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

export function useSavedLocation(): SavedLocation | null {
  const raw = useSyncExternalStore(subscribe, read, () => null);
  return useMemo(() => {
    try {
      return raw ? (JSON.parse(raw) as SavedLocation) : null;
    } catch {
      return null;
    }
  }, [raw]);
}

/** "Leeds LS6" for a postcode or a position. */
export function locate(query: { postcode: string } | { lat: number; lng: number }): Promise<Place> {
  const q = 'postcode' in query ? `postcode=${encodeURIComponent(query.postcode.trim())}` : `lat=${query.lat}&lng=${query.lng}`;
  return api<Place>(`/search/locate?${q}`);
}

/** A whole postcode with its space ("ls61aa" → "LS6 1AA"); a district stays as it is. */
export function formatPostcode(postcode: string): string {
  return postcode.trim().toUpperCase().replace(/^([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})$/, '$1 $2');
}

/** What to call a saved location: the postcode when we have the whole one, otherwise its label ("Leeds LS6"). */
export function placeName(location: SavedLocation): string {
  const postcode = formatPostcode(location.postcode ?? '');
  return postcode.includes(' ') ? postcode : location.label;
}

/** A postcode searched anywhere becomes the visitor's location: the district at once, the town once looked up. */
export function rememberPostcode(postcode: string) {
  const clean = formatPostcode(postcode);
  setLocation({ label: clean.split(/\s+/)[0], postcode: clean });
  void locate({ postcode: clean })
    .then((place) => setLocation({ label: place.label, postcode: clean }))
    .catch(() => {});
}

/** The offers page for a saved location. */
export function offersHrefFor(location: SavedLocation): string {
  if (location.postcode) return `/offers?postcode=${encodeURIComponent(location.postcode)}`;
  if (location.lat != null && location.lng != null) return `/offers?lat=${location.lat}&lng=${location.lng}`;
  return '/offers';
}
