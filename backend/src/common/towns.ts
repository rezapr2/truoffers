import { BadRequestException } from '@nestjs/common';
import { cityOf } from './cities';
import { geocodePostcode, normalisePostcode, outwardCode } from './postcode.util';

/*
 * Whether a listing's town is one. Each town listings name gets a page of its own (/takeaways/{town}), so a street typed
 * there, or a town cut off wrongly on import ("Smethwick S"), would become a page too.
 */

// "Dartmouth Middleway", "609 Bearwood Rd". Not "Chester-le-Street", nor the town of Street: a space comes before it.
const STREET = /\d|\s(road|rd|street|st|lane|ln|avenue|ave|drive|crescent|terrace|parade|middleway|ringway|highway|bypass|roundabout|trading estate|industrial estate|retail park|business park)\.?$/i;

// Further than this from the takeaway, it is another place of the same name. Post towns can be a good way off.
const NEAR_KM = 40;
// The most postcodes.io gives: with this many, the one meant may be missing
const MOST_PLACES = 100;
// Northern Ireland, the Channel Islands and the Isle of Man aren't among the places it knows
const NOT_COVERED = /^(BT|GY|JE|IM)\d/;

interface Place {
  name_1: string;
  name_2: string | null;
  latitude: number;
  longitude: number;
}

/** "King's Norton" and "Kings Norton", "Burton upon Trent" and "Burton-on-Trent", "Royal Leamington Spa" and "Leamington" are the same. */
const plain = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f'’.]/g, '')
    .toLowerCase()
    .replace(/[\s-]+/g, ' ')
    .trim()
    .replace(/\bupon\b/g, 'on')
    .replace(/^royal | spa$/g, '');

/** Also by its short name: "Hull" for Kingston upon Hull, "Newcastle" for Newcastle upon Tyne, "Brighton" for Brighton and Hove. */
function named(place: string, town: string): boolean {
  const [full, typed] = [plain(place), plain(town)];
  return full === typed || full.endsWith(` on ${typed}`) || ['on', 'under', 'and'].some((word) => full.startsWith(`${typed} ${word} `));
}

/** Null when postcodes.io can't be reached. */
async function placesCalled(town: string): Promise<Place[] | null> {
  try {
    const res = await fetch(`https://api.postcodes.io/places?q=${encodeURIComponent(town)}&limit=${MOST_PLACES}`, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const data = (await res.json()) as { result?: Place[] | null };
    return data.result ?? [];
  } catch {
    return null;
  }
}

function kmBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  return Math.hypot((a.lat - b.lat) * 111, (a.lng - b.lng) * 111 * Math.cos((a.lat * Math.PI) / 180));
}

/**
 * Whether there is a town, village or area of this name near the postcode. Streets never pass; anything else does when
 * postcodes.io can't be asked, so that its being down stops nobody adding a takeaway.
 */
export async function isTownNear(typed: string, postcode: string, at?: { lat: number; lng: number } | null): Promise<boolean> {
  const town = typed.trim();
  if (STREET.test(town)) return false;
  const district = outwardCode(normalisePostcode(postcode));
  const city = cityOf(district, []);
  if ((city && plain(city.name) === plain(town)) || NOT_COVERED.test(district)) return true;

  // It looks names up by their words, and has either "on" or "upon"
  const spellings = [town, town.replace(/([\s-])on([\s-])/i, '$1upon$2')].filter((s, i, all) => all.indexOf(s) === i);
  const [answers, middle] = await Promise.all([Promise.all(spellings.map(placesCalled)), at === undefined ? geocodePostcode(postcode) : at]);
  if (answers.some((places) => !places || places.length >= MOST_PLACES)) return true;
  return answers
    .flatMap((places) => places ?? [])
    .some((p) => [p.name_1, p.name_2].some((name) => name && named(name, town)) && (!middle || kmBetween(middle, { lat: p.latitude, lng: p.longitude }) <= NEAR_KM));
}

/** Refuses a town that isn't one. A listing can do without: it is then found by its postcode's city. */
export async function requireTown(town: string | undefined, postcode: string, at?: { lat: number; lng: number } | null): Promise<void> {
  if (!town?.trim() || (await isTownNear(town, postcode, at))) return;
  const city = cityOf(outwardCode(normalisePostcode(postcode)), [])?.name;
  throw new BadRequestException({
    message: `We can’t find a town called “${town.trim()}” near ${normalisePostcode(postcode)}. Check the spelling${city ? `, or enter ${city}` : ''}. A street goes in the address.`,
    code: 'unknown_town',
  });
}
