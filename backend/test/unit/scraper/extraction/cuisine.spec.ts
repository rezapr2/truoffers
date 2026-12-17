import * as cheerio from 'cheerio';
import type { PageRole } from '../../../../src/scraper/extraction/adapter.types';
import { cuisineHintsFromPage, cuisineSlug, rankCuisines } from '../../../../src/scraper/extraction/cuisine';

const PAGE = 'https://www.curryhouse.test/';
const hints = (html: string, roles: PageRole[] = ['home'], url = PAGE) => cuisineHintsFromPage(cheerio.load(html), url, roles);
const ranked = (...pages: [string, PageRole[]?][]) => rankCuisines(pages.flatMap(([html, roles], i) => hints(html, roles, `${PAGE}p${i}`)));
const summary = (html: string, roles?: PageRole[]) => ranked([html, roles]).map(({ key, score, likely }) => ({ key, score, likely }));

describe('cuisine suggestions from a takeaway website', () => {
  it('reads the title, description and main heading, with evidence', () => {
    const found = ranked([
      `<html><head><title>Curry House – Indian Takeaway in Sheffield</title>
        <meta name="description" content="Authentic Indian curries, delivered."></head>
        <body><h1>Authentic Indian cuisine, cooked fresh</h1></body></html>`,
    ]);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ key: 'indian', label: 'Indian', score: 3 + 2 + 2, likely: true });
    expect(found[0].evidence[0]).toEqual({ sourceUrl: `${PAGE}p0`, text: 'Curry House – Indian Takeaway in Sheffield', method: 'html:title' });
  });

  it("takes the restaurant's servesCuisine, including cuisines it has no words for", () => {
    const found = ranked([
      `<script type="application/ld+json">{"@context":"https://schema.org","@type":"Restaurant","name":"Sultan","servesCuisine":["Turkish, Kebab","Uzbek"]}</script>`,
    ]);
    expect(found.map((c) => [c.key, c.label, c.score])).toEqual([
      ['kebab', 'Kebab', 4],
      ['turkish', 'Turkish', 4],
      ['uzbek', 'Uzbek', 4],
    ]);
    expect(found[0].evidence[0].method).toBe('jsonld:servesCuisine');
  });

  it('counts distinct menu headings, capped, and needs three to pre-select from the menu alone', () => {
    const menu = `<title>Golden Dragon</title><h2>Chow Mein</h2><h2>Chop Suey</h2><h2>Sweet &amp; Sour</h2><h2>Dim Sum</h2><h2>Desserts</h2><h3>Ice Cream</h3>`;
    expect(summary(menu, ['menu'])).toEqual([
      { key: 'chinese', score: 3, likely: true },
      // Most menus have a dessert section: it adds at most one
      { key: 'desserts', score: 1, likely: false },
    ]);
    expect(summary('<h2>Chow Mein</h2>', ['menu'])).toEqual([{ key: 'chinese', score: 1, likely: false }]);
  });

  it('ignores menu headings on pages without a menu, and in the footer or navigation', () => {
    expect(hints('<h2>Pizzas</h2>', ['business'])).toEqual([]);
    expect(hints('<footer><h3>Indian</h3><h3>Chinese</h3></footer><nav><h4>Kebabs</h4></nav>', ['menu'])).toEqual([]);
  });

  it('treats "chicken" as a cuisine in the name, not in a dish', () => {
    expect(summary('<title>Dixy Chicken</title>').map((c) => c.key)).toEqual(['chicken']);
    expect(summary('<title>Raj</title><h2>Chicken Dishes</h2><h2>Chicken Tikka</h2>', ['menu']).map((c) => c.key)).toEqual(['indian']);
  });

  it('knows African takeaways by their country or their dishes', () => {
    expect(summary('<title>Mama Africa – Ethiopian Kitchen</title>').map((c) => c.key)).toEqual(['african']);
    expect(summary('<title>Lagos Grill</title><h2>Jollof Rice</h2><h2>Suya</h2><h2>Egusi &amp; Fufu</h2>', ['menu'])).toEqual([
      { key: 'african', score: 3, likely: true },
      { key: 'nigerian', score: 3, likely: true },
    ]);
  });

  it('suggests a cuisine and the region it belongs to', () => {
    expect(summary('<title>Yard Kitchen – Jamaican Takeaway</title>').map((c) => c.key)).toEqual(['caribbean', 'jamaican']);
    expect(summary('<title>Lagos Grill – Nigerian Food</title>').map((c) => c.key)).toEqual(['african', 'nigerian']);
  });

  it('does not read French fries or French toast as French cuisine', () => {
    expect(summary('<title>Le Petit Bistro – French Takeaway</title>').map((c) => c.key)).toEqual(['french']);
    expect(summary('<h2>French Fries</h2><h2>French Toast</h2>', ['menu']).map((c) => c.key)).not.toContain('french');
  });

  it('knows a halal takeaway, but adds little for halal menu headings', () => {
    expect(summary('<title>Cluck Shack | Halal Fried Chicken</title>')).toEqual([
      { key: 'chicken', score: 3, likely: true },
      { key: 'halal', score: 3, likely: true },
    ]);
    expect(summary('<meta name="description" content="All our meat is HMC certified">')).toEqual([{ key: 'halal', score: 2, likely: false }]);
    expect(summary('<title>Raj</title><h2>Halal Grill</h2><h2>Zabiha Lamb</h2>', ['menu'])).toEqual([{ key: 'halal', score: 1, likely: false }]);
  });

  it('counts the same source once however many pages repeat it', () => {
    const page = '<title>Pizza Palace</title><meta name="description" content="Pizza delivered">';
    const found = rankCuisines([...hints(page, ['home'], `${PAGE}a`), ...hints(page, ['home'], `${PAGE}b`)]);
    expect(found).toEqual([expect.objectContaining({ key: 'pizza', score: 3 + 2 })]);
  });

  it('ranks a mixed takeaway by its strongest signals', () => {
    const found = ranked([
      `<title>Pizza Palace | Pizza, Kebabs &amp; Burgers in Leeds</title>
       <h2>Pizzas</h2><h2>Kebabs</h2><h2>Burgers</h2><h2>Pasta</h2><h2>Desserts</h2>`,
      ['home'],
    ]);
    // Ties in alphabetical order
    expect(found.map((c) => [c.key, c.score, c.likely])).toEqual([
      ['burgers', 4, true],
      ['kebab', 4, true],
      ['pizza', 4, true],
      ['desserts', 1, false],
      ['italian', 1, false],
    ]);
  });

  it('makes slugs the way cuisines are usually named', () => {
    expect(cuisineSlug('Fish & Chips')).toBe('fish-and-chips');
    expect(cuisineSlug('  Sri Lankan ')).toBe('sri-lankan');
    expect(cuisineSlug('Döner')).toBe('doner');
  });
});
