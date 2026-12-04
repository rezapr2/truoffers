import type { ReactNode } from 'react';

/**
 * One illustration set for the cuisines, drawn in the brand's palette with the same outline, in place of emoji
 * (which look different on every phone). A cuisine is matched by keywords in its slug or name, so ones added in
 * Categories & cities still get a fitting picture; anything else gets the covered dish.
 */

const INK = '#10462F'; // brand-deep
const SUN = '#F3C141';
const TOMATO = '#EE5B3B';
const LEAF = '#7DB65A';
const CRUST = '#E3A55C';
const CREAM = '#FFF7E6';
const BROWN = '#8A5A3B';
const SAFFRON = '#E8892F';

const none = { stroke: 'none' };

const ART: Record<string, ReactNode> = {
  pizza: (
    <>
      <path d="M14 22 Q32 15 50 22 L32 56 Z" fill={SUN} />
      <path d="M12 15 Q32 7 52 15 L50 22 Q32 15 14 22 Z" fill={CRUST} />
      <circle cx="26" cy="29" r="3.6" fill={TOMATO} />
      <circle cx="37.5" cy="30" r="3.2" fill={TOMATO} />
      <circle cx="31" cy="42" r="3" fill={TOMATO} />
      <path d="M35.5 38.5 q3 -4.5 6.5 -1.5 q-3 4.5 -6.5 1.5 z" fill={LEAF} strokeWidth="1.8" />
    </>
  ),
  burger: (
    <>
      <path d="M12 31 C12 19 21 13 32 13 C43 13 52 19 52 31 Z" fill={CRUST} />
      <g fill={CREAM} {...none}>
        <ellipse cx="24" cy="21" rx="1.8" ry="1" transform="rotate(-20 24 21)" />
        <ellipse cx="32" cy="18" rx="1.8" ry="1" />
        <ellipse cx="40" cy="21" rx="1.8" ry="1" transform="rotate(20 40 21)" />
        <ellipse cx="28" cy="26" rx="1.8" ry="1" />
        <ellipse cx="36.5" cy="26" rx="1.8" ry="1" />
      </g>
      <path d="M10 31 H54 V34 q-3.67 3 -7.33 0 t-7.33 0 t-7.33 0 t-7.33 0 t-7.33 0 t-7.33 0 Z" fill={LEAF} />
      <rect x="11" y="36" width="42" height="7.5" rx="3.75" fill={BROWN} />
      <path d="M13 36 H51 L47 41 L42 37.5 L36 42 L30 37.5 L24 41.5 L19 37.5 Z" fill={SUN} />
      <path d="M12 45.5 H52 V47.5 C52 51 49.5 53 46 53 H18 C14.5 53 12 51 12 47.5 Z" fill={CRUST} />
    </>
  ),
  curry: (
    <>
      <g fill="none" opacity="0.55">
        <path d="M25 10 q-3 3.5 0 7 t0 7" />
        <path d="M32 7 q-3 3.5 0 7 t0 7" />
        <path d="M39 10 q-3 3.5 0 7 t0 7" />
      </g>
      <rect x="24" y="50" width="16" height="5.5" rx="2.5" fill={CREAM} />
      <path d="M10 32 H54 C54 45 44 53 32 53 C20 53 10 45 10 32 Z" fill={CREAM} />
      <path d="M12.5 40 C20 42.5 44 42.5 51.5 40" stroke={TOMATO} strokeWidth="3" fill="none" />
      <ellipse cx="32" cy="32" rx="22" ry="5.5" fill={SAFFRON} />
      <circle cx="25" cy="32" r="2" fill={CREAM} strokeWidth="1.6" />
      <circle cx="33" cy="33.5" r="1.7" fill={CREAM} strokeWidth="1.6" />
      <path d="M38 31.5 q2.5 -3.5 5.5 -1 q-2.5 3.5 -5.5 1 z" fill={LEAF} strokeWidth="1.6" />
    </>
  ),
  box: (
    <>
      <path d="M38 22 L47 3 M42 23 L52 5" fill="none" />
      <path d="M23 15 C23 4 41 4 41 15" fill="none" />
      <path d="M16 24 H48 L44 55 H20 Z" fill={CREAM} />
      <path d="M16 24 L21 14 H43 L48 24 Z" fill={CREAM} />
      <path d="M21 14 L26 24 M43 14 L38 24" fill="none" />
      <path d="M18.6 33 H45.4" stroke={TOMATO} strokeWidth="3" />
      <circle cx="32" cy="43" r="5" fill={TOMATO} />
    </>
  ),
  fish: (
    <>
      <g fill={SUN}>
        <rect x="18" y="12" width="5" height="22" rx="1.5" transform="rotate(-14 20.5 23)" />
        <rect x="25" y="9" width="5" height="24" rx="1.5" transform="rotate(-5 27.5 21)" />
        <rect x="32" y="9" width="5" height="24" rx="1.5" transform="rotate(5 34.5 21)" />
        <rect x="39" y="12" width="5" height="22" rx="1.5" transform="rotate(14 41.5 23)" />
      </g>
      <path d="M12 28 H52 L43 56 H21 Z" fill={CREAM} />
      <path d="M14.3 35 H49.7 M16.2 41 H47.8" stroke={TOMATO} strokeWidth="3" />
      <path d="M50 46.5 L57.5 41 V52 Z" fill={CRUST} />
      <path d="M28 46.5 C32.5 39 46 39 51 46.5 C46 54 32.5 54 28 46.5 Z" fill={CRUST} />
      <circle cx="34.5" cy="45.5" r="1.4" fill={INK} {...none} />
    </>
  ),
  kebab: (
    <>
      <path d="M9 55 L55 9" strokeWidth="5" fill="none" />
      <path d="M9 55 L55 9" stroke={CREAM} strokeWidth="1.5" fill="none" />
      <rect x="13" y="38" width="13" height="13" rx="3.5" fill={BROWN} transform="rotate(-45 19.5 44.5)" />
      <rect x="23.5" y="29" width="10" height="10" rx="2" fill={LEAF} transform="rotate(-45 28.5 34)" />
      <rect x="29" y="22" width="13" height="13" rx="3.5" fill={BROWN} transform="rotate(-45 35.5 28.5)" />
      <circle cx="42.5" cy="21.5" r="5.5" fill={TOMATO} />
      <rect x="44" y="11" width="10" height="10" rx="2" fill={SUN} transform="rotate(-45 49 16)" />
    </>
  ),
  noodles: (
    <>
      <g fill="none" strokeWidth="4.5">
        <path d="M29 31 C27 24 32 20 30 13" />
        <path d="M35 31 C37 24 32 20 35 13" />
      </g>
      <g fill="none" stroke={SUN} strokeWidth="2">
        <path d="M29 31 C27 24 32 20 30 13" />
        <path d="M35 31 C37 24 32 20 35 13" />
      </g>
      <path d="M51 5 L29 14.5 M54 9.5 L31 16.5" fill="none" />
      <path d="M10 32 H54 C54 45 44 53 32 53 C20 53 10 45 10 32 Z" fill={TOMATO} />
      <path d="M13 40.5 C20 43 44 43 51 40.5" stroke={CREAM} strokeWidth="2.5" fill="none" />
      <rect x="24" y="50.5" width="16" height="5" rx="2.5" fill={TOMATO} />
      <ellipse cx="32" cy="32" rx="22" ry="5.5" fill={CREAM} />
      <g fill="none" strokeWidth="4">
        <path d="M17 32 q3.5 -2.5 7 0 t7 0" />
        <path d="M33 32.5 q3.5 -2.5 7 0 t7 0" />
      </g>
      <g fill="none" stroke={SUN} strokeWidth="1.8">
        <path d="M17 32 q3.5 -2.5 7 0 t7 0" />
        <path d="M33 32.5 q3.5 -2.5 7 0 t7 0" />
      </g>
    </>
  ),
  chicken: (
    <>
      <path d="M35 36 L50 51" strokeWidth="8" fill="none" />
      <path d="M35 36 L50 51" stroke={CREAM} strokeWidth="3.5" fill="none" />
      <circle cx="53.5" cy="48.5" r="3.4" fill={CREAM} />
      <circle cx="48.5" cy="53.5" r="3.4" fill={CREAM} />
      <path d="M50.5 48.5 L48.5 50.5" stroke={CREAM} strokeWidth="4" />
      <path d="M41 41 C31 48 14 43 11 30 C8 17 20 8 31 12 C43 16.5 46 30 41 41 Z" fill={CRUST} />
      <path d="M17 24 C17.5 19.5 21 16.5 25.5 16" stroke={CREAM} strokeWidth="2.5" fill="none" />
    </>
  ),
  dessert: (
    <>
      <path d="M18 34 H46 L42 55 H22 Z" fill={TOMATO} />
      <path d="M26 34 L27.5 55 M32 34 V55 M38 34 L36.5 55" strokeWidth="1.5" opacity="0.45" fill="none" />
      <path d="M15 34 C12 28.5 17.5 24 22 25.5 C21 18.5 28 15 32.5 18.5 C36.5 14.5 44.5 17.5 42.5 25.5 C47 24.5 52 29 49 34 Z" fill={CREAM} />
      <g strokeWidth="2.2" fill="none">
        <path d="M22 30 l2 -1.5" stroke={SUN} />
        <path d="M30 27 l2.2 0.8" stroke={LEAF} />
        <path d="M39 29.5 l1.6 -1.9" stroke={TOMATO} />
        <path d="M27 22.5 l1.8 1.3" stroke={SUN} />
        <path d="M36.5 22.5 l2 -0.6" stroke={LEAF} />
      </g>
      <path d="M33 11 C33.5 7.5 36 5.5 38.5 5" fill="none" strokeWidth="2" />
      <circle cx="32.5" cy="14" r="4.2" fill={TOMATO} />
    </>
  ),
  pasta: (
    <>
      <ellipse cx="32" cy="41" rx="24" ry="13" fill={CREAM} />
      <ellipse cx="32" cy="41" rx="17" ry="8.5" fill="none" strokeWidth="1.6" opacity="0.35" />
      <path d="M16.5 39 C16.5 27.5 24.5 21.5 32 21.5 C39.5 21.5 47.5 27.5 47.5 39 C40 44.5 24 44.5 16.5 39 Z" fill={SUN} />
      <g fill="none" strokeWidth="1.6" opacity="0.55">
        <path d="M21 36.5 C25 29.5 37 28.5 43 35" />
        <path d="M24 39.5 C29 34 37 34 41 38.5" />
      </g>
      <path d="M25.5 27.5 C26.5 22.5 37.5 22.5 38.5 27.5 C38.5 32 26 32 25.5 27.5 Z" fill={TOMATO} />
      <path d="M35.5 21.5 C38.5 17 43.5 18 44.5 20.5 C41.5 23.5 37.5 23.5 35.5 21.5 Z" fill={LEAF} strokeWidth="1.8" />
    </>
  ),
  dish: (
    <>
      <circle cx="32" cy="19.5" r="3.2" fill={SUN} />
      <path d="M12 44 C12 31 21 23 32 23 C43 23 52 31 52 44 Z" fill={SUN} />
      <path d="M19 38.5 C20 33.5 23.5 29.5 28 28.5" stroke={CREAM} strokeWidth="2.5" fill="none" />
      <rect x="8" y="44" width="48" height="5.5" rx="2.75" fill={CREAM} />
    </>
  ),
};

// First match wins; checked against the cuisine's slug and name.
const KEYWORDS: [RegExp, keyof typeof ART][] = [
  [/pizza/, 'pizza'],
  [/burger|american|grill|bbq/, 'burger'],
  [/indian|curry|bangla|nepal|pakistan|biryani/, 'curry'],
  [/chinese|cantonese|sichuan|dim.?sum/, 'box'],
  [/fish|chip|chippy|seafood/, 'fish'],
  [/kebab|doner|shawarma|turkish|greek|lebanese|middle.?east|gyro/, 'kebab'],
  [/thai|noodle|ramen|japan|sushi|vietnam|korea|malay|asian/, 'noodles'],
  [/chicken|wing|peri/, 'chicken'],
  [/dessert|cake|sweet|ice.?cream|bakery|waffle|donut|doughnut/, 'dessert'],
  [/italian|pasta|spaghetti/, 'pasta'],
];

export function cuisineArtKey(cuisine: { slug?: string; name?: string }) {
  const text = `${cuisine.slug ?? ''} ${cuisine.name ?? ''}`.toLowerCase();
  return KEYWORDS.find(([re]) => re.test(text))?.[1] ?? 'dish';
}

export default function CuisineArt({ slug, name, className = 'w-10 h-10' }: { slug?: string; name?: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      aria-hidden="true"
      focusable="false"
      stroke={INK}
      strokeWidth="2.5"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      {ART[cuisineArtKey({ slug, name })]}
    </svg>
  );
}
