// Postcode helpers. Geocoding tries postcodes.io (free, no key) and falls
// back to a static outward-code table so dev/seed works offline.

const OUTWARD_COORDS: Record<string, [number, number]> = {
  // [lng, lat]
  M1: [-2.2426, 53.4794], M14: [-2.2338, 53.4451], M13: [-2.2202, 53.4569],
  M20: [-2.2312, 53.4172], M4: [-2.2266, 53.4841], M8: [-2.2394, 53.5183],
  B1: [-1.909, 52.4796], B5: [-1.8944, 52.4692], B12: [-1.8817, 52.4632],
  B19: [-1.9095, 52.5009], LS1: [-1.5486, 53.7997], LS6: [-1.5734, 53.8188],
  LS8: [-1.5108, 53.8331], S1: [-1.4701, 53.3792], S7: [-1.4877, 53.3499],
  L1: [-2.9834, 53.4048], NG1: [-1.1465, 52.9536], YO21: [-0.6431, 54.4837],
  M44: [-2.4225, 53.445], OL1: [-2.1092, 53.5444], SK4: [-2.1729, 53.4213],
  E1: [-0.0662, 51.5152], N1: [-0.1032, 51.5362], SW9: [-0.1146, 51.4622],
  G1: [-4.2481, 55.8587],
};

export function outwardCode(postcode: string): string {
  const clean = postcode.trim().toUpperCase().replace(/\s+/g, ' ');
  return clean.split(' ')[0];
}

export function normalisePostcode(postcode: string): string {
  return postcode.trim().toUpperCase().replace(/\s+/g, ' ');
}

// The postcode itself (a few doors), or only the middle of its district (can be miles out)
export const LOCATION_ACCURACIES = ['postcode', 'district'] as const;
export type LocationAccuracy = (typeof LOCATION_ACCURACIES)[number];

export async function geocodePostcode(
  postcode: string,
): Promise<{ lng: number; lat: number; area: string; accuracy: LocationAccuracy } | null> {
  const area = outwardCode(postcode);
  try {
    const res = await fetch(
      `https://api.postcodes.io/postcodes/${encodeURIComponent(postcode.trim())}`,
      { signal: AbortSignal.timeout(4000) },
    );
    if (res.ok) {
      const data: any = await res.json();
      if (data?.result?.longitude != null) {
        return { lng: data.result.longitude, lat: data.result.latitude, area, accuracy: 'postcode' };
      }
    }
    // Outward-code-only searches (e.g. "M14") resolve via the outcode endpoint
    const res2 = await fetch(
      `https://api.postcodes.io/outcodes/${encodeURIComponent(area)}`,
      { signal: AbortSignal.timeout(4000) },
    );
    if (res2.ok) {
      const data: any = await res2.json();
      if (data?.result?.longitude != null) {
        return { lng: data.result.longitude, lat: data.result.latitude, area, accuracy: 'district' };
      }
    }
  } catch {
    // fall through to static table
  }
  const coords = OUTWARD_COORDS[area];
  if (coords) return { lng: coords[0], lat: coords[1], area, accuracy: 'district' };
  return null;
}

// The most postcodes.io looks up in one request
export const BULK_POSTCODES = 100;

/** [lng, lat] of each full postcode that exists, keyed as it was given. Throws when postcodes.io can't be reached. */
export async function locatePostcodes(postcodes: string[]): Promise<Map<string, [number, number]>> {
  const res = await fetch('https://api.postcodes.io/postcodes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ postcodes }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`postcodes.io answered ${res.status}`);
  const data: any = await res.json();
  const found = new Map<string, [number, number]>();
  for (const { query, result } of data?.result ?? []) {
    if (result?.longitude != null) found.set(query, [result.longitude, result.latitude]);
  }
  return found;
}

export interface PlaceLookup {
  postcode: string;
  area: string;
  // The council area postcodes.io gives, e.g. "Leeds"; absent offline
  town?: string;
  lat: number;
  lng: number;
}

/** A postcode (full or outward code) to its place, for the location shown in the header. */
export async function lookupPostcode(postcode: string): Promise<PlaceLookup | null> {
  const clean = normalisePostcode(postcode);
  const area = outwardCode(clean);
  try {
    const full = await fetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(clean)}`, { signal: AbortSignal.timeout(4000) });
    if (full.ok) {
      const r: any = (await full.json())?.result;
      if (r?.longitude != null) return { postcode: r.postcode ?? clean, area: r.outcode ?? area, town: r.admin_district ?? undefined, lat: r.latitude, lng: r.longitude };
    }
    const out = await fetch(`https://api.postcodes.io/outcodes/${encodeURIComponent(area)}`, { signal: AbortSignal.timeout(4000) });
    if (out.ok) {
      const r: any = (await out.json())?.result;
      if (r?.longitude != null) return { postcode: area, area, town: Array.isArray(r.admin_district) ? r.admin_district[0] : undefined, lat: r.latitude, lng: r.longitude };
    }
  } catch {
    // fall through to the static table
  }
  const coords = OUTWARD_COORDS[area];
  return coords ? { postcode: clean, area, lat: coords[1], lng: coords[0] } : null;
}

/** A position (e.g. the phone's) to the nearest postcode and its place. */
export async function reversePostcode(lat: number, lng: number): Promise<PlaceLookup | null> {
  try {
    const res = await fetch(`https://api.postcodes.io/postcodes?lon=${lng}&lat=${lat}&limit=1&radius=2000`, { signal: AbortSignal.timeout(4000) });
    if (res.ok) {
      const r: any = (await res.json())?.result?.[0];
      if (r?.postcode) return { postcode: r.postcode, area: r.outcode, town: r.admin_district ?? undefined, lat, lng };
    }
  } catch {
    // fall through to the static table
  }
  // Offline: the nearest known district, if it is close
  let best: { area: string; km: number } | null = null;
  for (const [area, [aLng, aLat]] of Object.entries(OUTWARD_COORDS)) {
    const km = Math.hypot((aLat - lat) * 111, (aLng - lng) * 111 * Math.cos((lat * Math.PI) / 180));
    if (!best || km < best.km) best = { area, km };
  }
  return best && best.km < 15 ? { postcode: best.area, area: best.area, lat, lng } : null;
}

// A whole UK postcode, or just its outward code (district): "LS6 1AA", "ls61aa", "LS6"
export const FULL_POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i;
export const OUTWARD_CODE = /^[A-Z]{1,2}\d[A-Z\d]?$/i;
// Typing that is on its way to being a postcode: one or two letters then a digit
export const POSTCODE_START = /^[A-Z]{1,2}\d/i;

/**
 * Postcodes that start with what was typed, for the search box's suggestions: the district itself when the
 * typing is a whole outward code, then full postcodes from postcodes.io. Offline, the districts we know.
 */
export async function autocompletePostcodes(typed: string, limit = 5): Promise<string[]> {
  const clean = normalisePostcode(typed);
  const out: string[] = [];
  if (OUTWARD_CODE.test(clean)) out.push(clean);
  try {
    const res = await fetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(clean)}/autocomplete?limit=${limit}`, {
      signal: AbortSignal.timeout(3000),
    });
    if (res.ok) {
      const result: unknown = (await res.json())?.result;
      if (Array.isArray(result)) out.push(...result.filter((p): p is string => typeof p === 'string'));
      return [...new Set(out)].slice(0, limit);
    }
  } catch {
    // fall through to the static table
  }
  const compact = clean.replace(/\s/g, '');
  out.push(...Object.keys(OUTWARD_COORDS).filter((area) => area.startsWith(compact)));
  return [...new Set(out)].slice(0, limit);
}

/** Straight-line miles between two [lng, lat] points, to one decimal place. */
export function milesBetween([lng1, lat1]: number[], [lng2, lat2]: number[]): number {
  const rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return Math.round(3958.8 * 2 * Math.asin(Math.sqrt(a)) * 10) / 10;
}
