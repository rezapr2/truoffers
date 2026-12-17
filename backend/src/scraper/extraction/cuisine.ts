import type { CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';
import type { CuisineHint, CuisineSource, CuisineSuggestion, FieldEvidence, PageRole } from './adapter.types';
import { evidenceFor } from './evidence';
import { BUSINESS_TYPE, jsonLdNodes } from './jsonld';
import { collapse } from './text';

interface Cuisine {
  // The slug the cuisine (Category) usually has
  key: string;
  label: string;
  // Words that name it anywhere: the takeaway's name, its description, its menu headings
  terms: RegExp;
  // Words that only name it in the takeaway's own name ("Dixy Chicken"): on a menu they're just a dish
  nameTerms?: RegExp;
  // The most its menu headings can add: low for what most menus have a section of (desserts, burgers)
  menuCap?: number;
}

const CUISINES: Cuisine[] = [
  { key: 'pizza', label: 'Pizza', terms: /\b(?:pizzas?|pizzeria|calzones?)\b/i },
  {
    key: 'indian',
    label: 'Indian',
    terms:
      /\b(?:indian|tandoori?|balti|biri?yanis?|tikka|masala|korma|madras|vindaloo|jalfrezi|bhuna|pakoras?|bhajis?|samosas?|naans?|dopiaza|rogan josh|dhansak|pasanda|curry house|curries)\b/i,
  },
  {
    key: 'chinese',
    label: 'Chinese',
    terms: /\b(?:chinese|cantonese|szechuan|sichuan|peking|chow mein|chop suey|dim sum|kung pao|foo yung|sweet (?:and|&) sour|egg fried rice)\b/i,
  },
  {
    key: 'fish-and-chips',
    label: 'Fish & Chips',
    terms: /\b(?:fish\s*(?:and|&|'n'?|n)\s*chips|fish bar|chip shop|chippy|chippie|fish suppers?|haddock)\b/i,
  },
  { key: 'kebab', label: 'Kebab', terms: /\b(?:kebabs?|kebap|d[oö]ner|shish|shawarmas?)\b/i },
  { key: 'burgers', label: 'Burgers', terms: /\bburgers?\b/i, menuCap: 1 },
  { key: 'thai', label: 'Thai', terms: /\b(?:thai|tom yum|massaman|pad see ew|green curry|red curry)\b/i },
  {
    key: 'chicken',
    label: 'Chicken',
    terms: /\b(?:fried chicken|peri[\s-]?peri|piri[\s-]?piri|chicken wings|wings|chicken shop|southern fried)\b/i,
    nameTerms: /\bchicken\b/i,
    menuCap: 2,
  },
  { key: 'desserts', label: 'Desserts', terms: /\b(?:desserts?|gelato|ice cream|waffles?|cr[eê]pes?|milkshakes?|sundaes?|cookie dough)\b/i, menuCap: 1 },
  { key: 'italian', label: 'Italian', terms: /\b(?:italian|trattoria|ristorante|pastas?|lasagne|lasagna|risotto|carbonara)\b/i },
  { key: 'turkish', label: 'Turkish', terms: /\b(?:turkish|lahmacun|pide|ocakbasi)\b/i },
  { key: 'japanese', label: 'Japanese', terms: /\b(?:japanese|sushi|ramen|teriyaki|katsu|bento|yakitori|tempura)\b/i },
  { key: 'mexican', label: 'Mexican', terms: /\b(?:mexican|burritos?|tacos?|quesadillas?|fajitas?|enchiladas?)\b/i },
  { key: 'caribbean', label: 'Caribbean', terms: /\b(?:caribbean|jamaican|jerk)\b/i },
  {
    key: 'african',
    label: 'African',
    terms:
      /\b(?:african|afro|nigerian|ghanaian|senegalese|sierra leonean|cameroonian|congolese|ethiopian|eritrean|somali|kenyan|ugandan|zimbabwean|jollof|suya|egusi|fufu|injera|ugali|nyama choma)\b/i,
  },
  // Also Caribbean, Nigerian also African, Cantonese also Chinese: a takeaway can have both
  { key: 'jamaican', label: 'Jamaican', terms: /\b(?:jamaican|ackee|saltfish)\b/i },
  { key: 'nigerian', label: 'Nigerian', terms: /\b(?:nigerian|jollof|suya|egusi)\b/i },
  { key: 'cantonese', label: 'Cantonese', terms: /\b(?:cantonese|hong kong)\b/i },
  { key: 'greek', label: 'Greek', terms: /\b(?:greek|souvlaki|gyros)\b/i },
  { key: 'arabian', label: 'Arabian', terms: /\b(?:arabian|arabic|mandi|kabsa)\b/i },
  { key: 'malaysian', label: 'Malaysian', terms: /\b(?:malaysian|nasi lemak|rendang|laksa)\b/i },
  { key: 'spanish', label: 'Spanish', terms: /\b(?:spanish|tapas|paella)\b/i, menuCap: 1 },
  // Not "French fries" or "French toast"
  { key: 'french', label: 'French', terms: /\b(?:french(?!\s+(?:fries|fry|toast|dressing|bread|stick))|bistro|brasserie)\b/i },
  { key: 'german', label: 'German', terms: /\b(?:german|bratwurst|schnitzel|currywurst)\b/i },
  { key: 'asian', label: 'Asian', terms: /\b(?:asian|pan[\s-]asian)\b/i, menuCap: 1 },
  { key: 'lebanese', label: 'Lebanese', terms: /\b(?:lebanese|manakish)\b/i },
  { key: 'persian', label: 'Persian', terms: /\b(?:persian|iranian)\b/i },
  { key: 'vietnamese', label: 'Vietnamese', terms: /\b(?:vietnamese|pho|banh mi)\b/i },
  { key: 'korean', label: 'Korean', terms: /\b(?:korean|bibimbap|kimchi)\b/i },
  { key: 'nepalese', label: 'Nepalese', terms: /\b(?:nepalese|nepali|momos?)\b/i },
  { key: 'bangladeshi', label: 'Bangladeshi', terms: /\bbangladeshi\b/i },
  { key: 'pakistani', label: 'Pakistani', terms: /\bpakistani\b/i },
  { key: 'vegan', label: 'Vegan', terms: /\b(?:vegan|plant[\s-]based)\b/i, menuCap: 1 },
  { key: 'halal', label: 'Halal', terms: /\b(?:halal|zabihah?|HMC[\s-]certified|halal monitoring committee|halal food authority)\b/i, menuCap: 1 },
  { key: 'breakfast', label: 'Breakfast', terms: /\b(?:breakfasts?|full english)\b/i, menuCap: 1 },
];

const SOURCE_WEIGHT: Record<CuisineSource, number> = { jsonld: 4, name: 3, description: 2, h1: 2, menu: 1 };
// One strong mention (structured data, the name or title), or three distinct menu headings
export const LIKELY_CUISINE_SCORE = 3;
const DEFAULT_MENU_CAP = 3;
const MAX_SUGGESTIONS = 6;
const MAX_EVIDENCE = 3;
const MAX_HEADINGS = 120;
const MAX_HEADING_CHARS = 48;
const MAX_HINTS_PER_PAGE = 40;

const MENU_ROLES: PageRole[] = ['menu', 'home', 'offers', 'branch'];
const HEADINGS = 'h2, h3, h4, [class*="category-name" i], [class*="category-title" i], [class*="section-title" i]';
// Site-wide chrome: a platform's footer often lists every cuisine it serves
const CHROME = 'footer, nav, [class*="footer" i], [class*="cookie" i], [role="navigation"]';

export function cuisineSlug(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// The cuisines a piece of text names.
export function cuisinesIn(text: string, source: CuisineSource): Cuisine[] {
  const nameLike = source === 'name' || source === 'jsonld';
  return CUISINES.filter((c) => c.terms.test(text) || (nameLike && c.nameTerms?.test(text)));
}

/**
 * Where one page names a cuisine: the restaurant's servesCuisine in its structured data, its name and title,
 * its description, its main heading, and (on pages that hold a menu) the menu's section headings.
 */
export function cuisineHintsFromPage($: CheerioAPI, url: string, roles: PageRole[]): CuisineHint[] {
  const hints: CuisineHint[] = [];
  const add = (source: CuisineSource, text: string, method: string, evidenceText = text) => {
    const clean = collapse(text);
    if (!clean) return;
    for (const cuisine of cuisinesIn(clean, source)) {
      hints.push({ key: cuisine.key, label: cuisine.label, source, evidence: evidenceFor(url, evidenceText, method) });
    }
  };

  for (const node of jsonLdNodes($).filter((n) => n.types.some((t) => BUSINESS_TYPE.test(t)))) {
    const serves = node.data.servesCuisine;
    const values = (Array.isArray(serves) ? serves : [serves])
      .filter((v): v is string => typeof v === 'string')
      .flatMap((v) => v.split(/[,/|;]/))
      .map((v) => collapse(v))
      .filter((v) => v.length >= 2 && v.length <= 40);
    const text = JSON.stringify({ servesCuisine: serves });
    for (const value of values) {
      const known = cuisinesIn(value, 'jsonld');
      if (known.length) {
        for (const cuisine of known) hints.push({ key: cuisine.key, label: cuisine.label, source: 'jsonld', evidence: evidenceFor(url, text, 'jsonld:servesCuisine') });
      } else if (cuisineSlug(value)) {
        // A cuisine the list above doesn't know may still be one the admins have set up
        hints.push({ key: cuisineSlug(value), label: value, source: 'jsonld', evidence: evidenceFor(url, text, 'jsonld:servesCuisine') });
      }
    }
  }

  const siteName = $('meta[property="og:site_name"]').attr('content');
  if (siteName) add('name', siteName, 'html:og_site_name');
  const title = $('title').first().text();
  if (title) add('name', title, 'html:title');
  const description = $('meta[name="description" i]').attr('content') ?? $('meta[property="og:description"]').attr('content');
  if (description) add('description', description, 'html:meta_description');
  for (const h1 of $('h1').slice(0, 2).toArray()) add('h1', $(h1).text(), 'html:h1');

  if (roles.some((r) => MENU_ROLES.includes(r))) {
    for (const el of $(HEADINGS).slice(0, MAX_HEADINGS).toArray() as Element[]) {
      if ($(el).closest(CHROME).length) continue;
      const text = collapse($(el).text());
      if (text && text.length <= MAX_HEADING_CHARS) add('menu', text, 'html:menu_heading');
    }
  }
  return hints.slice(0, MAX_HINTS_PER_PAGE);
}

/**
 * The cuisines a whole website points to, strongest first. A source counts once per cuisine however many
 * pages repeat it (every page has the site's name in its title); each distinct menu heading adds a little,
 * up to a cap.
 */
export function rankCuisines(hints: CuisineHint[]): CuisineSuggestion[] {
  const capOf = new Map(CUISINES.map((c) => [c.key, c.menuCap ?? DEFAULT_MENU_CAP]));
  const byKey = new Map<string, { label: string; sources: Set<CuisineSource>; headings: Set<string>; evidence: FieldEvidence[] }>();
  // Strongest first, so the evidence kept is the most telling
  const ordered = [...hints].sort((a, b) => SOURCE_WEIGHT[b.source] - SOURCE_WEIGHT[a.source]);
  for (const hint of ordered) {
    let entry = byKey.get(hint.key);
    if (!entry) {
      entry = { label: hint.label, sources: new Set(), headings: new Set(), evidence: [] };
      byKey.set(hint.key, entry);
    }
    if (hint.source === 'menu') entry.headings.add(hint.evidence.text.toLowerCase());
    else entry.sources.add(hint.source);
    const seen = entry.evidence.some((e) => e.text === hint.evidence.text && e.method === hint.evidence.method);
    if (!seen && entry.evidence.length < MAX_EVIDENCE) entry.evidence.push(hint.evidence);
  }
  return [...byKey.entries()]
    .map(([key, entry]) => {
      const strong = [...entry.sources].reduce((sum, source) => sum + SOURCE_WEIGHT[source], 0);
      const score = strong + Math.min(entry.headings.size, capOf.get(key) ?? DEFAULT_MENU_CAP);
      return { key, label: entry.label, score, likely: score >= LIKELY_CUISINE_SCORE, evidence: entry.evidence };
    })
    .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key))
    .slice(0, MAX_SUGGESTIONS);
}
