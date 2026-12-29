/** A town's name in its address: "West Bromwich" → "west-bromwich". The API reads hyphens as spaces (or hyphens). */
export const townSlug = (town: string) => town.trim().toLowerCase().replace(/\s+/g, '-');

/** A town's page of takeaways, /takeaways/{town}. */
export const townHref = (town: string) => `/takeaways/${encodeURIComponent(townSlug(town))}`;

/** From GET /businesses/cities and /businesses/towns: each with its live offers now. */
export type CityOffers = { name: string; slug: string; offers: number };
export type TownOffers = { town: string; offers: number };

/** From GET /businesses/cuisine-pages: a cuisine in a town, with its takeaways and their live offers. */
export interface CuisinePage {
  town: { name: string; slug: string };
  cuisine: { name: string; slug: string };
  count: number;
  /** How many of those takeaways have a live offer */
  withOffers: number;
  offers: number;
  /** Enough takeaways to be in search results (Admin → Settings → Cuisine pages) */
  listed: boolean;
}

/** One cuisine's takeaways in one town, /takeaways/{town}/{cuisine}. */
export const cuisineHref = ({ town, cuisine }: Pick<CuisinePage, 'town' | 'cuisine'>) => `${townHref(town.slug)}/${encodeURIComponent(cuisine.slug)}`;

/** The town pages that have a live offer, each listed once: the ones search engines are given. The rest are noindex. */
export function townsWithOffers(cities: CityOffers[] | null, towns: TownOffers[] | null): { href: string; name: string }[] {
  // A city's page has the takeaways with its postcodes, whatever town their addresses name, so its own figure decides
  const cityHrefs = new Set((cities ?? []).map((c) => townHref(c.slug)));
  const found = new Map<string, string>();
  for (const c of cities ?? []) if (c.offers > 0) found.set(townHref(c.slug), c.name);
  for (const t of towns ?? []) {
    const href = townHref(t.town);
    if (t.offers > 0 && !cityHrefs.has(href) && !found.has(href)) found.set(href, t.town);
  }
  return [...found].map(([href, name]) => ({ href, name }));
}
