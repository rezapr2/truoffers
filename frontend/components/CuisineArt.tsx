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
  taco: (
    <>
      <g transform="rotate(-16 32 36)">
        <path d="M8 44 C8 27 19 15 32 15 C45 15 56 27 56 44 Z" fill={SUN} />
        <g fill={CRUST} {...none}>
          <circle cx="22" cy="26" r="1.5" />
          <circle cx="33" cy="21" r="1.5" />
          <circle cx="43" cy="27" r="1.5" />
          <circle cx="28" cy="31" r="1.5" />
          <circle cx="38" cy="33" r="1.5" />
        </g>
        <path d="M7 44 l3 -6 l3 5 l3 -6 l3 5 l3 -6 l3 5 l3 -6 l3 5 l3 -6 l3 5 l3 -6 l3 5 l3 -6 l3 5 l3 -6 l3 6 Z" fill={LEAF} />
        <circle cx="19" cy="41" r="3" fill={TOMATO} strokeWidth="1.8" />
        <circle cx="35" cy="41" r="3" fill={TOMATO} strokeWidth="1.8" />
        <path d="M24 44 C25 40 30 40 31 44 M40 44 C41 40 46 40 47 44" fill={BROWN} strokeWidth="1.8" />
        <path d="M6 44 H58 C56 49 51 52 45 52 H19 C13 52 8 49 6 44 Z" fill={SUN} />
      </g>
    </>
  ),
  wrap: (
    <>
      <g transform="rotate(-30 32 32)">
        <rect x="6" y="21" width="48" height="22" rx="11" fill={CREAM} />
        <path d="M19 21.5 C23.5 28 23.5 36 19 42.5 M30 21 C34.5 28 34.5 36 30 43" stroke={CRUST} strokeWidth="2.2" fill="none" />
        <ellipse cx="51" cy="32" rx="6" ry="11" fill={BROWN} />
        <circle cx="50" cy="26.5" r="2.4" fill={LEAF} strokeWidth="1.6" />
        <circle cx="52.5" cy="33" r="2.4" fill={TOMATO} strokeWidth="1.6" />
        <circle cx="49.5" cy="38" r="2.2" fill={SUN} strokeWidth="1.6" />
      </g>
    </>
  ),
  sandwich: (
    <>
      <path d="M40 16 L61 52 H22 Z" fill={CRUST} />
      <path d="M30 14 L18.6 32 H41.4 Z" fill={CREAM} />
      <path d="M15.5 37 H44.5 L47.7 42 H12.3 Z" fill={TOMATO} />
      <path d="M17 32 H43 L47 37.5 l-3.4 -1.8 l-3.4 2 l-3.4 -2 l-3.4 2 l-3.4 -2 l-3.4 2 l-3.4 -2 l-3.4 2 l-3.4 -2 l-3.4 1.8 Z" fill={LEAF} />
      <path d="M12.3 42 H47.7 L49.6 45 H10.4 Z" fill={SUN} />
      <path d="M10.4 45 H49.6 L54 52 H6 Z" fill={CREAM} />
    </>
  ),
  bread: (
    <>
      <path d="M11 52 V33 C11 22 20 16 32 16 C44 16 53 22 53 33 V52 Z" fill={CRUST} />
      <g stroke={CREAM} strokeWidth="2.6" fill="none">
        <path d="M20 26 l6 6" />
        <path d="M29 22 l6 6" />
        <path d="M38 22 l6 6" />
      </g>
      <path d="M11 45 H53" strokeWidth="2" opacity="0.45" fill="none" />
    </>
  ),
  fries: (
    <>
      <g fill={SUN}>
        <rect x="18" y="12" width="5" height="24" rx="1.5" transform="rotate(-12 20.5 24)" />
        <rect x="24.5" y="8" width="5" height="26" rx="1.5" transform="rotate(-4 27 21)" />
        <rect x="31" y="9" width="5" height="26" rx="1.5" transform="rotate(4 33.5 22)" />
        <rect x="37.5" y="10" width="5" height="26" rx="1.5" transform="rotate(10 40 23)" />
        <rect x="43" y="15" width="5" height="22" rx="1.5" transform="rotate(18 45.5 26)" />
      </g>
      <path d="M13 28 Q32 37 51 28 L46 56 H18 Z" fill={TOMATO} />
      <path d="M26 44 C26 39.5 38 39.5 38 44 C38 48.5 26 48.5 26 44 Z" fill={SUN} strokeWidth="2" />
    </>
  ),
  drink: (
    <>
      <path d="M33 19 L39 4" strokeWidth="6" fill="none" />
      <path d="M33 19 L39 4" stroke={SUN} strokeWidth="2.5" fill="none" />
      <path d="M18 24 C18 14 46 14 46 24 Z" fill={CREAM} />
      <rect x="15" y="22" width="34" height="5" rx="2.5" fill={CREAM} />
      <path d="M18 27 H46 L42 56 H22 Z" fill={TOMATO} />
      <path d="M19.4 37 H44.6" stroke={CREAM} strokeWidth="3" fill="none" />
    </>
  ),
  coffee: (
    <>
      <g fill="none" opacity="0.55">
        <path d="M21 9 q-3 3.5 0 7 t0 7" />
        <path d="M28 6 q-3 3.5 0 7 t0 7" />
        <path d="M35 9 q-3 3.5 0 7 t0 7" />
      </g>
      <path d="M42 33 C52 32 53 46 42 46" strokeWidth="7" fill="none" />
      <path d="M42 33 C52 32 53 46 42 46" stroke={CREAM} strokeWidth="2.5" fill="none" />
      <rect x="6" y="52" width="46" height="5" rx="2.5" fill={CREAM} />
      <path d="M13 27 H43 V44 C43 49 39 53 34 53 H22 C17 53 13 49 13 44 Z" fill={CREAM} />
      <path d="M13.5 36 H42.5" stroke={TOMATO} strokeWidth="3" fill="none" />
      <ellipse cx="28" cy="27" rx="15" ry="3.5" fill={BROWN} />
    </>
  ),
  breakfast: (
    <>
      <path d="M44 44 L58 58" strokeWidth="7" fill="none" />
      <path d="M44 44 L58 58" stroke={BROWN} strokeWidth="2.5" fill="none" />
      <circle cx="29" cy="31" r="23" fill={BROWN} />
      <circle cx="29" cy="31" r="18" fill="none" strokeWidth="1.6" opacity="0.4" />
      <path d="M17 33 C13 26 18 17 26 19 C31 13 41 18 39 26 C44 31 39 40 31 38 C26 43 19 40 17 33 Z" fill={CREAM} />
      <circle cx="28" cy="28.5" r="5.5" fill={SUN} />
      <path d="M25.5 26 C26.5 24.8 28 24.3 29.3 24.5" stroke={CREAM} strokeWidth="1.8" fill="none" />
      <path d="M19 44 q3 -3 6 0 t6 0 t6 0" stroke={TOMATO} strokeWidth="4.5" fill="none" />
    </>
  ),
  salad: (
    <>
      <path d="M12 34 C9 26 16 20 22 24 C23 15 33 13 36 20 C41 14 51 18 50 26 C55 27 56 32 53 34 Z" fill={LEAF} />
      <path d="M22 24 C24 28 25 31 25 34 M36 20 C36 25 35.5 30 34 34" strokeWidth="1.8" opacity="0.5" fill="none" />
      <circle cx="18" cy="31" r="3.6" fill={TOMATO} />
      <circle cx="44" cy="29" r="4" fill={CREAM} strokeWidth="2" />
      <circle cx="44" cy="29" r="1.4" fill={LEAF} {...none} />
      <path d="M10 34 H54 C54 46 44 54 32 54 C20 54 10 46 10 34 Z" fill={SUN} />
      <path d="M12.5 41 C20 43.5 44 43.5 51.5 41" stroke={CREAM} strokeWidth="2.5" fill="none" />
    </>
  ),
  steak: (
    <>
      <path d="M8 34 C8 22 20 14 34 15 C48 16 57 24 55 34 C53 44 42 50 28 49 C16 48 8 44 8 34 Z" fill={BROWN} />
      <path d="M12 29 C14.5 22 23 17.5 33 18" stroke={CREAM} strokeWidth="4" fill="none" />
      <g stroke={CRUST} strokeWidth="3" fill="none">
        <path d="M17 39 L27 25" />
        <path d="M26 44 L37 28" />
        <path d="M36 44 L45 31" />
      </g>
      <path d="M44 20 q5 -6 12 -6 M48.5 16.5 l-1.5 -4 M52.5 14.8 l0.8 -4" stroke={LEAF} strokeWidth="2.2" fill="none" />
    </>
  ),
  pie: (
    <>
      <g fill="none" opacity="0.55">
        <path d="M25 6 q-3 3.5 0 7 t0 7" />
        <path d="M39 6 q-3 3.5 0 7 t0 7" />
      </g>
      <path d="M9 36 H55 L50 53 H14 Z" fill={CREAM} />
      <path d="M19 36.5 L20.5 53 M27 36.5 L27.5 53 M37 36.5 L36.5 53 M45 36.5 L43.5 53" strokeWidth="1.5" opacity="0.4" fill="none" />
      <path d="M10 36 C10 27 20 22 32 22 C44 22 54 27 54 36 Z" fill={CRUST} />
      <path d="M8 36 q3 -3 6 0 t6 0 t6 0 t6 0 t6 0 t6 0 t6 0 t6 0" stroke={CRUST} strokeWidth="5" fill="none" />
      <path d="M8 36 q3 -3 6 0 t6 0 t6 0 t6 0 t6 0 t6 0 t6 0 t6 0" strokeWidth="1.6" fill="none" />
      <g stroke={CREAM} strokeWidth="2.4" fill="none">
        <path d="M26 27 l3 3" />
        <path d="M35 27 l3 3" />
      </g>
    </>
  ),
  rice: (
    <>
      <path d="M13 33 C13 22 22 16 32 16 C42 16 51 22 51 33 Z" fill={CREAM} />
      <g fill="none" strokeWidth="1.6" opacity="0.45">
        <path d="M22 24 l2 1" />
        <path d="M30 20.5 l2 -0.5" />
        <path d="M38 23 l2 1.5" />
        <path d="M26 29 l2 -0.8" />
        <path d="M43 29 l1.5 -1.2" />
      </g>
      <path d="M33 19 q3 -4.5 6.5 -1.5 q-3 4.5 -6.5 1.5 z" fill={LEAF} strokeWidth="1.8" />
      <rect x="24" y="50" width="16" height="5.5" rx="2.5" fill={LEAF} />
      <path d="M10 32 H54 C54 45 44 53 32 53 C20 53 10 45 10 32 Z" fill={LEAF} />
      <path d="M12.5 40 C20 42.5 44 42.5 51.5 40" stroke={CREAM} strokeWidth="2.5" fill="none" />
    </>
  ),
  soup: (
    <>
      <g fill="none" opacity="0.55">
        <path d="M18 9 q-3 3.5 0 7 t0 7" />
        <path d="M26 6 q-3 3.5 0 7 t0 7" />
      </g>
      <path d="M38 30 L52 9" strokeWidth="7" fill="none" />
      <path d="M38 30 L52 9" stroke={CREAM} strokeWidth="2.5" fill="none" />
      <path d="M7 32 H57 C57 45 46 53 32 53 C18 53 7 45 7 32 Z" fill={CREAM} />
      <path d="M9.5 39 C18 42 46 42 54.5 39" stroke={LEAF} strokeWidth="3" fill="none" />
      <ellipse cx="32" cy="32" rx="25" ry="5.5" fill={TOMATO} />
      <rect x="18" y="29.5" width="4" height="4" rx="1" fill={SUN} strokeWidth="1.6" />
      <rect x="27" y="31" width="4" height="4" rx="1" fill={SUN} strokeWidth="1.6" />
      <path d="M43.5 33 q2.5 -3.5 5.5 -1 q-2.5 3.5 -5.5 1 z" fill={LEAF} strokeWidth="1.6" />
    </>
  ),
  duck: (
    <>
      <ellipse cx="32" cy="47" rx="26" ry="8" fill={CREAM} />
      <path d="M35 29 L48 16" strokeWidth="7" fill="none" />
      <path d="M35 29 L48 16" stroke={CREAM} strokeWidth="2.8" fill="none" />
      <circle cx="47.5" cy="12.5" r="3" fill={CREAM} />
      <circle cx="51.5" cy="16.5" r="3" fill={CREAM} />
      <path d="M12 39 C12 28 23 22 35 24 C47 26 54 33 52 41 C50 48 40 51 30 51 C20 51 12 47 12 39 Z" fill={SAFFRON} />
      <path d="M18 34 C20 30 25 27.5 30 27.5" stroke={CREAM} strokeWidth="2.5" fill="none" />
      <path d="M26 43 C32 45.5 40 45 46 41" strokeWidth="1.8" opacity="0.45" fill="none" />
    </>
  ),
  grocery: (
    <>
      <rect x="31" y="6" width="7" height="28" rx="3.5" fill={CRUST} transform="rotate(18 34.5 20)" />
      <path d="M34 15 l3 2 M33 21 l3 2" stroke={CREAM} strokeWidth="2" fill="none" transform="rotate(18 34.5 20)" />
      <path d="M17 30 C13 22 18 15 24 18 C25 12 32 13 31 20 C30 25 26 28 25 31 Z" fill={LEAF} />
      <circle cx="44" cy="27" r="6" fill={TOMATO} />
      <path d="M44 21 C44 18.5 45.5 17 47.5 16.5" strokeWidth="2" fill="none" />
      <path d="M12 29 H52 L48 56 H16 Z" fill={CRUST} />
      <path d="M12.6 35 H51.4" strokeWidth="1.8" opacity="0.45" fill="none" />
    </>
  ),
  paella: (
    <>
      <rect x="2.5" y="28.5" width="9" height="7" rx="3.5" fill={BROWN} />
      <rect x="52.5" y="28.5" width="9" height="7" rx="3.5" fill={BROWN} />
      <circle cx="32" cy="32" r="22" fill={BROWN} />
      <circle cx="32" cy="32" r="18" fill={SUN} />
      <g fill="none" strokeWidth="6">
        <path d="M21 27 a5 5 0 1 1 6 6" />
        <path d="M37 37 a5 5 0 1 1 6 6" />
      </g>
      <g fill="none" stroke={TOMATO} strokeWidth="2.5">
        <path d="M21 27 a5 5 0 1 1 6 6" />
        <path d="M37 37 a5 5 0 1 1 6 6" />
      </g>
      <g fill={LEAF} strokeWidth="1.6">
        <circle cx="25" cy="41" r="2" />
        <circle cx="31" cy="44" r="2" />
        <circle cx="41" cy="24" r="2" />
      </g>
      <path d="M33 33 L43 20 C47 24 46 30 33 33 Z" fill={CREAM} strokeWidth="2" />
    </>
  ),
  croissant: (
    <>
      <ellipse cx="11.5" cy="44" rx="4.5" ry="7" fill={CRUST} transform="rotate(-58 11.5 44)" />
      <ellipse cx="52.5" cy="44" rx="4.5" ry="7" fill={CRUST} transform="rotate(58 52.5 44)" />
      <ellipse cx="20.5" cy="37" rx="7" ry="10.5" fill={SUN} transform="rotate(-38 20.5 37)" />
      <ellipse cx="43.5" cy="37" rx="7" ry="10.5" fill={SUN} transform="rotate(38 43.5 37)" />
      <ellipse cx="32" cy="33" rx="9" ry="13.5" fill={CRUST} />
      <path d="M28 25 C29 22.5 31 21 33.5 21" stroke={CREAM} strokeWidth="2.4" fill="none" />
    </>
  ),
  pretzel: (
    <>
      <path d="M40 46 C34 38 28 30 24 22 C20 14 10 16 10 28 C10 42 20 52 32 52 C44 52 54 42 54 28 C54 16 44 14 40 22 C36 30 30 38 24 46" strokeWidth="10" fill="none" />
      <path d="M40 46 C34 38 28 30 24 22 C20 14 10 16 10 28 C10 42 20 52 32 52 C44 52 54 42 54 28 C54 16 44 14 40 22 C36 30 30 38 24 46" stroke={CRUST} strokeWidth="5" fill="none" />
      <g fill={CREAM} {...none}>
        <circle cx="13" cy="33" r="1.2" />
        <circle cx="20" cy="47" r="1.2" />
        <circle cx="45" cy="47" r="1.2" />
        <circle cx="51" cy="24" r="1.2" />
        <circle cx="32" cy="52" r="1.2" />
      </g>
    </>
  ),
  pepper: (
    <>
      <path d="M33 21 C33 14 37 9 43 8" strokeWidth="5" fill="none" />
      <path d="M33 21 C33 14 37 9 43 8" stroke={LEAF} strokeWidth="1.8" fill="none" />
      <path d="M13 36 C13 24 22 20 32 22 C42 20 51 24 51 36 C51 47 43 55 32 55 C21 55 13 47 13 36 Z" fill={TOMATO} />
      <path d="M25 24 C21 32 21 45 26 53 M39 24 C43 32 43 45 38 53" strokeWidth="1.8" opacity="0.45" fill="none" />
      <path d="M22 23.5 C25 17 39 17 42 23.5 C37 21.5 27 21.5 22 23.5 Z" fill={LEAF} />
      <path d="M18 34 C18.5 30 21 27.5 24.5 27" stroke={CREAM} strokeWidth="2.5" fill="none" />
    </>
  ),
  pot: (
    <>
      <g fill="none" opacity="0.55">
        <path d="M25 6 q-3 3.5 0 7 t0 7" />
        <path d="M39 6 q-3 3.5 0 7 t0 7" />
      </g>
      <path d="M13 31 C13 23 22 19 32 19 C42 19 51 23 51 31 Z" fill={SAFFRON} />
      <g fill={TOMATO} strokeWidth="1.6">
        <circle cx="24" cy="26" r="2" />
        <circle cx="38" cy="24.5" r="2" />
      </g>
      <path d="M30 25 q2.5 -3.5 5.5 -1 q-2.5 3.5 -5.5 1 z" fill={LEAF} strokeWidth="1.6" />
      <rect x="4" y="33" width="10" height="6" rx="3" fill={BROWN} />
      <rect x="50" y="33" width="10" height="6" rx="3" fill={BROWN} />
      <path d="M11 30 H53 V45 C53 51 49 55 43 55 H21 C15 55 11 51 11 45 Z" fill={BROWN} />
      <path d="M11.5 37 H52.5" stroke={CRUST} strokeWidth="3" fill="none" />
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

export type CuisineArtKey = keyof typeof ART;
// Every illustration, for the design system and the Android drawables (scripts/cuisine-art-android.mjs)
export const CUISINE_ART_KEYS = Object.keys(ART) as CuisineArtKey[];

// First match wins; checked against the cuisine's slug and name. Keep android/.../ui/components/Basics.kt in step.
const KEYWORDS: [RegExp, CuisineArtKey][] = [
  [/breakfast/, 'breakfast'],
  [/pizza|calzone/, 'pizza'],
  [/burger|american|grill|bbq/, 'burger'],
  [/indian|curry|bangla|nepal|pakistan|biryani|tandoori/, 'curry'],
  [/chinese|cantonese|sichuan|dim.?sum/, 'box'],
  [/duck/, 'duck'],
  [/fish|chip|chippy|seafood/, 'fish'],
  [/kebab|doner|shawarma|turkish|greek|lebanese|middle.?east|arab|gyro/, 'kebab'],
  [/thai|noodle|ramen|japan|sushi|vietnam|korea|malay|asian|chow.?mein/, 'noodles'],
  [/chicken|wing|peri/, 'chicken'],
  [/milkshake|shake|smoothie|juice|drink|bubble.?tea/, 'drink'],
  [/dessert|cake|sweet|ice.?cream|bakery|waffle|donut|doughnut/, 'dessert'],
  [/italian|pasta|spaghetti/, 'pasta'],
  [/mexican|taco/, 'taco'],
  [/wrap|burrito/, 'wrap'],
  [/sandwich|panini|\bdeli\b/, 'sandwich'],
  [/\bbread\b/, 'bread'],
  [/\bfries\b/, 'fries'],
  [/coffee|cafe|café/, 'coffee'],
  [/salad|vegan|vegetarian|veggie/, 'salad'],
  [/steak|pork|halal|meat|butcher/, 'steak'],
  [/\bpies?\b/, 'pie'],
  [/\brice\b/, 'rice'],
  [/soup/, 'soup'],
  [/grocer|supermarket|convenience/, 'grocery'],
  [/spanish|paella|tapas/, 'paella'],
  [/french|croissant/, 'croissant'],
  [/german|pretzel/, 'pretzel'],
  [/caribbean|jamaica|jerk/, 'pepper'],
  [/africa|nigeria|ghana|ethiopia|jollof/, 'pot'],
];

export function cuisineArtKey(cuisine: { slug?: string; name?: string }): CuisineArtKey {
  const text = `${cuisine.slug ?? ''} ${cuisine.name ?? ''}`.toLowerCase();
  return KEYWORDS.find(([re]) => re.test(text))?.[1] ?? 'dish';
}

export default function CuisineArt({
  slug,
  name,
  art,
  className = 'w-10 h-10',
}: {
  slug?: string;
  name?: string;
  // One illustration by its key, in place of matching the cuisine
  art?: CuisineArtKey;
  className?: string;
}) {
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
      {ART[art ?? cuisineArtKey({ slug, name })]}
    </svg>
  );
}
