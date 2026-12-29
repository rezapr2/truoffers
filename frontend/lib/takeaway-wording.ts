import type { Business } from './types';

/*
 * A takeaway's address and intro, written from its listing: "1720 Bristol Road South, Rednal, Birmingham, B45 9QD" and
 * "Me 2 You Pizza is a pizza, burger and kebab takeaway in Rednal, Birmingham, offering delivery and collection." A
 * part without data is left out, never guessed.
 *
 * Imports only types, so `npm test` can run it as it is.
 */

// Lists (offers near you, Following) come from the API without the postcode, address and city
type Address = Partial<Pick<Business, 'address' | 'town' | 'postcode' | 'city'>>;

const SMALL_WORDS = new Set(['and', 'by', 'in', 'le', 'next', 'of', 'on', 'the', 'to', 'under', 'upon', 'with']);

/** "small heath" → "Small Heath", "stoke-on-trent" → "Stoke-on-Trent", "HIGH STREET" → "High Street". Capitals a word has are kept. */
function capitals(text: string): string {
  // All in capitals, and long enough not to be initials
  const quiet = /[A-Z]{4}/.test(text) && !/[a-z]/.test(text) ? text.toLowerCase() : text;
  return quiet.replace(/(^|[\s(/-])([a-z][^\s(/-]*)/g, (_, before: string, word: string) =>
    before && SMALL_WORDS.has(word) ? before + word : before + word.charAt(0).toUpperCase() + word.slice(1),
  );
}

const words = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Whole words only: "Preimer Trading Estate" ends "Unit 9b Preimer Trading Estate". */
const endsWith = (text: string, end: string) => ` ${words(text)}`.endsWith(` ${words(end)}`);
const contains = (text: string, part: string) => ` ${words(text)} `.includes(` ${words(part)} `);

// Counties and countries have no place in a UK postal address
const COUNTY =
  /shire$|^(uk|u\.k\.|gb|united kingdom|great britain|england|scotland|wales|northern ireland|cornwall|cumbria|devon|dorset|(county|co\.?) durham|((east|west) )?sussex|essex|greater (london|manchester)|kent|merseyside|(west )?midlands|norfolk|northumberland|rutland|somerset|suffolk|surrey|tyne (and|&) wear)$/i;

const ROAD_OR_BUILDING =
  /\b(road|rd|street|st|lane|ln|avenue|ave|way|middleway|queensway|ringway|drive|dr|close|court|crescent|terrace|parade|row|square|place|gardens|centre|center|precinct|arcade|mall|plaza|market|estate|buildings?|house|works|floor|(retail|business|industrial|trading) park)\.?$/i;

export interface AddressParts {
  /** Unit, number, street: everything before the area */
  street: string[];
  /** The part of the city it is in, when that is known: "Rednal" */
  area?: string;
  /** The city, or the town when it isn't part of one: "Birmingham", "Redditch" */
  city?: string;
  postcode?: string;
}

/**
 * The listing's address in order, each part once and with capitals. Imported ones repeat the town and postcode, mix
 * their order and have no capitals: "1720 Bristol Road South, rednal,birmingham, Rednal, Rednal".
 */
export function addressParts({ address, town, city: listedCity, postcode }: Address): AddressParts {
  const named = capitals(town?.trim() ?? '');
  // "Newcastle" and "Newcastle upon Tyne" are one place, as the listing writes it
  const samePlace = !!listedCity && !!named && (contains(named, listedCity) || contains(listedCity, named));
  const city = (samePlace ? named : listedCity) || named || undefined;
  // The listing's town, inside its city. An import can have the road there instead ("Dartmouth Middleway")
  const inCity = city && named && named !== city ? named : undefined;
  const area = inCity && !ROAD_OR_BUILDING.test(inCity) ? inCity : undefined;
  const places = [listedCity, city, area].filter((place) => !!place) as string[];

  const street: string[] = [];
  for (const raw of [...(address ?? '').split(/[,\n]+/), inCity && !area ? inCity : '']) {
    let part = raw.trim().replace(/\s+/g, ' ');
    // "12 Otley Road Leeds LS6 3HN" in one piece
    const compact = postcode?.replace(/\s+/g, '');
    if (compact) part = part.replace(new RegExp(`(^|\\s)${[...compact].join('\\s?')}$`, 'i'), '').trim();
    for (const place of places) {
      if (words(part) !== words(place) && endsWith(part, place) && /\s\S+\s/.test(part.slice(0, -place.length))) part = part.slice(0, -place.length).trim();
    }
    if (!words(part) || places.some((place) => words(place) === words(part)) || (street.length > 0 && COUNTY.test(part))) continue;
    if (!street.some((earlier) => endsWith(earlier, part))) street.push(capitals(part));
  }

  if (area || !city) return { street, area, city, postcode };
  // "12 Otley Road, Headingley" in Leeds: a name on its own after the street is the part of the city
  const last = street.at(-1);
  const isArea = street.length > 1 && !!last && /^[a-z][a-z'’ -]+$/i.test(last) && last.split(' ').length <= 3 && !ROAD_OR_BUILDING.test(last) && !contains(last, city) && /\d/.test(street.at(-2)!);
  return isArea ? { street: street.slice(0, -1), area: last, city, postcode } : { street, city, postcode };
}

/** "1720 Bristol Road South, Rednal, Birmingham, B45 9QD". */
export function fullAddress(place: Address): string {
  const { street, area, city, postcode } = addressParts(place);
  return [...street, area, city, postcode].filter(Boolean).join(', ');
}

/** The same address for schema.org: the city (or town) apart from what comes before it. */
export function postalAddress(place: Address) {
  const { street, area, city, postcode } = addressParts(place);
  return {
    '@type': 'PostalAddress',
    streetAddress: [...street, area].filter(Boolean).join(', ') || undefined,
    addressLocality: city,
    postalCode: postcode,
    addressCountry: 'GB',
  };
}

// Names of peoples and places, which keep their capital in a sentence. Admins add cuisines, so there are more here than
// the site lists today.
const PROPER = new Set(
  `african american arabian arabic asian bangladeshi bengali brazilian british cantonese caribbean chinese cypriot eastern
  english ethiopian european filipino french german greek indian indonesian iranian iraqi irish italian jamaican japanese
  korean kurdish lebanese malaysian mediterranean mexican middle moroccan nepalese nepali nigerian pakistani persian
  peruvian polish portuguese punjabi romanian russian scottish sichuan singaporean somali spanish sri lankan syrian
  taiwanese thai tibetan turkish vietnamese yemeni`.split(/\s+/),
);
// Plurals that don't just lose their "s" before "takeaway"
const ONE_OF: Record<string, string> = { curries: 'curry', fries: 'fries', groceries: 'grocery', chips: 'chips', wings: 'wings', sandwiches: 'sandwich' };

/** A cuisine as it is said before "takeaway": "Burgers" → "burger", "Fish & Chips" → "fish and chips", "Indian" stays. */
function asKind(cuisine: string): string {
  const said = cuisine
    .trim()
    .replace(/\s*&\s*/g, ' and ')
    .split(/\s+/)
    // "BBQ" is initials
    .map((word) => (PROPER.has(word.toLowerCase()) || /^[A-Z]{2,}$/.test(word) ? word : word.toLowerCase()));
  const last = said.pop() ?? '';
  return [...said, ONE_OF[last] ?? last.replace(/([^aius])s$/, '$1')].join(' ');
}

/** What a cuisine's page in a town says about itself, from its name and its figures now. */
export function cuisinePageWording(cuisine: string, town: string, { count, withOffers, offers }: { count: number; withOffers: number; offers: number }) {
  const kind = asKind(cuisine);
  const last = kind.split(' ').at(-1)!;
  // Spelt as the site spells it, but for the plural: "Burgers" → "Burger", "Fish & Chips" stays
  const name = [...cuisine.trim().split(/\s+/).slice(0, -1), last[0].toUpperCase() + last.slice(1)].join(' ');
  const many = (n: number, thing: string) => `${n} ${thing}${n === 1 ? '' : 's'}`;
  const deals = !offers
    ? 'None has a live offer right now.'
    : count === 1
      ? `It has ${many(offers, 'live offer')} right now.`
      : `${withOffers === count ? 'All' : withOffers} of them ${withOffers === 1 ? 'has' : 'have'} a live offer right now, ${many(offers, 'offer')} in all.`;
  return {
    name,
    title: `${name} Takeaways & Offers in ${town}`,
    description: `Compare ${kind} takeaways and offers in ${town}. See deals, opening hours and ratings, then order direct. Free to use.`,
    heading: `${name} takeaways in ${town}`,
    intro: count
      ? `TruOffers lists ${many(count, `${kind} takeaway`)} in ${town}. ${count === 1 && !offers ? 'It has no live offer right now.' : deals} Order direct from the takeaway.`
      : `TruOffers lists no ${kind} takeaways in ${town} right now.`,
  };
}

const listOf = (items: string[]) => [items.slice(0, -1).join(', '), items.at(-1)].filter(Boolean).join(' and ');

/**
 * The intro of a takeaway that hasn't written its own: "Me 2 You Pizza is a pizza, burger and kebab takeaway in Rednal,
 * Birmingham, offering delivery and collection."
 */
export function aboutTakeaway(business: Address & Pick<Business, 'name' | 'categories' | 'delivery' | 'collection'>): string {
  const cuisines = (business.categories as ({ name?: string } | string)[] | undefined)?.flatMap((c) => (typeof c === 'object' && c?.name ? [asKind(c.name)] : [])) ?? [];
  const kind = [listOf(cuisines), 'takeaway'].filter(Boolean).join(' ');
  const { area, city } = addressParts(business);
  const place = [area, city].filter(Boolean).join(', ');
  const ways = [business.delivery !== false && 'delivery', business.collection !== false && 'collection'].filter((way) => !!way) as string[];
  return `${business.name.trim()} is ${/^(?!eu)[aeiou]/i.test(kind) ? 'an' : 'a'} ${kind}${place && ` in ${place}`}${ways.length ? `, offering ${listOf(ways)}` : ''}.`;
}
