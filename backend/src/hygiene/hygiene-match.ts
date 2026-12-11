import { normaliseBusinessName } from '../common/business-identity';
import { FhrsEstablishment, namesMatch, postcodesMatch } from './fhrs.service';

export interface TakeawayIdentity {
  name: string;
  postcode: string;
  address?: string;
}

// Words that don't tell one takeaway from another
const FILLER = new Set(['the', 'and', 'takeaway', 'takeaways', 'take', 'away', 'restaurant', 'cafe', 'co', 'uk']);
// What a shop sells: "Dominos" and "Dominos Pizza" are one shop, "Pizza Palace" and "Kebab Palace" are not
const FOOD = new Set([
  'pizza', 'pizzas', 'pizzeria', 'kebab', 'kebabs', 'grill', 'burger', 'burgers', 'fried', 'chicken', 'peri', 'fish', 'chips', 'chippy', 'fryer',
  'chinese', 'indian', 'thai', 'turkish', 'italian', 'mexican', 'bangladeshi', 'curry', 'tandoori', 'balti', 'sushi', 'noodle', 'noodles',
  'food', 'foods', 'kitchen', 'bar', 'diner', 'house', 'desserts',
]);

function words(name: string): string[] {
  return (normaliseBusinessName(name) ?? '').split(' ').filter((word) => word && !FILLER.has(word));
}

// "Bun N Dough / Adams Pizza" is one kitchen with two names; "24/7" and "c/o" are not two names
const TWO_NAMES = /\s+\/\s+|(?<=\p{L}{2})\/(?=\p{L}{2})/u;

/** The register often holds "ABC Foods Ltd T/A Golden Dragon", "Wok Inn / Golden Dragon" or "Golden Dragon (Unit 4)". */
function nameVariants(raw: string): string[][] {
  const plain = raw.replace(/\([^)]*\)/g, ' ');
  const trading = plain.split(/\s+(?:t\/a|trading as)\s+/i);
  // "Dallas Pizza/Kebab" is not also a shop called "Kebab"
  const joined = trading.flatMap((part) => part.split(TWO_NAMES)).filter((part) => words(part).some((word) => !FOOD.has(word)));
  const parts = [plain, ...trading, ...joined];
  return [...new Set(parts.map((part) => words(part).join(' ')))].filter(Boolean).map((name) => name.split(' '));
}

const anyPair = (a: string, b: string, test: (left: string[], right: string[]) => boolean) =>
  nameVariants(a).some((left) => nameVariants(b).some((right) => test(left, right)));

export function sameName(a: string, b: string): boolean {
  return anyPair(a, b, (left, right) => left.join('') === right.join(''));
}

/** Stricter than the claim check's namesMatch: nobody looks at these matches before the public sees them. */
export function similarName(a: string, b: string): boolean {
  return anyPair(a, b, (left, right) => {
    const shared = left.filter((word) => right.includes(word));
    if (!shared.some((word) => !FOOD.has(word))) return false;
    const all = new Set([...left, ...right]);
    if (new Set(shared).size / all.size >= 0.6) return true;
    const [short, long] = left.length <= right.length ? [left, right] : [right, left];
    return short.every((word, i) => long[i] === word) && long.slice(short.length).every((word) => FOOD.has(word));
  });
}

function streetNumbers(address?: string): string[] {
  return address?.toLowerCase().match(/\b\d+[a-z]?\b/g) ?? [];
}

/** True or false when both addresses have a number to compare, null when one has none. */
function numbersAgree(a?: string, b?: string): boolean | null {
  const left = streetNumbers(a);
  const right = streetNumbers(b);
  if (!left.length || !right.length) return null;
  return left.some((n) => right.includes(n));
}

/** "Caspian Pizza Harborne", on the High Street in Harborne, is "Caspian Pizza". */
function withoutBranch(name: string, address?: string): string {
  const places = new Set(words(address ?? ''));
  const kept = words(name);
  while (kept.length && places.has(kept[kept.length - 1])) kept.pop();
  return kept.join(' ');
}

/** Only at the same street number: without its branch, a name says less about which shop it is. */
function sameShopAtNumber(takeaway: TakeawayIdentity, e: FhrsEstablishment): boolean {
  if (!numbersAgree(takeaway.address, e.address)) return false;
  const ours = withoutBranch(takeaway.name, takeaway.address);
  const theirs = withoutBranch(e.name, e.address);
  return similarName(ours, e.name) || similarName(takeaway.name, theirs);
}

/**
 * The one register entry that is this takeaway: same postcode, and the same or a very similar name. Null when
 * there is none, or when several fit equally well: no rating is better than another shop's rating.
 */
export function pickEstablishment(takeaway: TakeawayIdentity, candidates: FhrsEstablishment[]): FhrsEstablishment | null {
  const here = candidates.filter((e) => postcodesMatch(e.postcode, takeaway.postcode));
  const same = here.filter((e) => sameName(takeaway.name, e.name));
  const hits = same.length
    ? same
    : here.filter(
        (e) => (similarName(takeaway.name, e.name) && numbersAgree(takeaway.address, e.address) !== false) || sameShopAtNumber(takeaway, e),
      );
  if (hits.length <= 1) return hits[0] ?? null;
  const atNumber = hits.filter((e) => numbersAgree(takeaway.address, e.address));
  return atNumber.length === 1 ? atNumber[0] : null;
}

/**
 * Whether a stored register entry is still this takeaway. The looser name check is allowed here because the
 * entry may be one the owner picked and a moderator approved.
 */
export function stillMatches(takeaway: TakeawayIdentity, e: FhrsEstablishment): boolean {
  return postcodesMatch(e.postcode, takeaway.postcode) && (namesMatch(e.name, takeaway.name) || sameName(takeaway.name, e.name));
}
