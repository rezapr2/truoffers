// The UK's bank holidays, worked out from their rules. The same rules as the site's (frontend/lib/bank-holidays.ts):
// test/unit/open-now.spec.ts compares the two. All dates are YYYY-MM-DD.

type Nation = 'england-and-wales' | 'scotland' | 'northern-ireland';

/** One-off holidays the government adds, such as for a coronation. Keep in step with the site's ONE_OFF. */
const ONE_OFF: { date: string; nations?: Nation[] }[] = [];

/** By the letters a postcode starts with. Without one, England's: the holidays most of the UK has. */
function nationOf(postcode: string | undefined): Nation {
  const letters = /^[A-Z]{1,2}(?=\d)/.exec(postcode?.trim().toUpperCase() ?? '')?.[0] ?? '';
  if (letters === 'BT') return 'northern-ireland';
  return /^(AB|DD|DG|EH|FK|G|HS|IV|KA|KW|KY|ML|PA|PH|TD|ZE)$/.test(letters) ? 'scotland' : 'england-and-wales';
}

const utc = (year: number, month: number, day: number) => new Date(Date.UTC(year, month - 1, day));
const iso = (date: Date) => date.toISOString().slice(0, 10);
const plus = (date: Date, days: number) => new Date(date.getTime() + days * 86_400_000);
const isWeekend = (date: Date) => date.getUTCDay() % 6 === 0;

const firstMonday = (year: number, month: number) => {
  const first = utc(year, month, 1);
  return plus(first, (8 - first.getUTCDay()) % 7);
};
const lastMonday = (year: number, month: number) => {
  const last = utc(year, month + 1, 0);
  return plus(last, -((last.getUTCDay() + 6) % 7));
};

/** Easter Sunday (the Gregorian calendar's rule, as Meeus gives it). */
function easter(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return utc(year, Math.floor(n / 31), (n % 31) + 1);
}

const years = new Map<string, Set<string>>();

/** The year's holidays for one nation. */
function holidaysOf(year: number, nation: Nation): Set<string> {
  const key = `${nation} ${year}`;
  const known = years.get(key);
  if (known) return known;
  const scotland = nation === 'scotland';
  const ireland = nation === 'northern-ireland';
  const sunday = easter(year);
  const days = [
    utc(year, 1, 1),
    ...(scotland ? [utc(year, 1, 2)] : []),
    // St Patrick's Day
    ...(ireland ? [utc(year, 3, 17)] : []),
    // Good Friday and Easter Monday
    plus(sunday, -2),
    ...(scotland ? [] : [plus(sunday, 1)]),
    firstMonday(year, 5),
    lastMonday(year, 5),
    // Battle of the Boyne
    ...(ireland ? [utc(year, 7, 12)] : []),
    scotland ? firstMonday(year, 8) : lastMonday(year, 8),
    // St Andrew's Day
    ...(scotland ? [utc(year, 11, 30)] : []),
    utc(year, 12, 25),
    utc(year, 12, 26),
  ];
  const found = new Set(days.map(iso));
  // One at a weekend is moved to the next weekday that isn't a holiday already. The day itself still counts here
  for (const date of days) {
    if (!isWeekend(date)) continue;
    let moved = date;
    while (isWeekend(moved) || found.has(iso(moved))) moved = plus(moved, 1);
    found.add(iso(moved));
  }
  for (const { date, nations } of ONE_OFF) if (date.startsWith(`${year}-`) && (!nations || nations.includes(nation))) found.add(date);
  years.set(key, found);
  return found;
}

/** Whether a date is a bank holiday where the postcode, or its district, is. */
export function isBankHoliday(date: string, postcode?: string): boolean {
  return holidaysOf(Number(date.slice(0, 4)), nationOf(postcode)).has(date);
}
