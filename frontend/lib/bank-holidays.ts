// The UK's bank holidays, worked out from their rules, so nothing has to be fetched or topped up each year. All dates
// are YYYY-MM-DD. Imports nothing, so `npm test` can run it as it is.

type Nation = 'england-and-wales' | 'scotland' | 'northern-ireland';

/** One-off holidays the government adds, such as for a coronation: { date, name, nations } (nations left out: all). */
const ONE_OFF: { date: string; name: string; nations?: Nation[] }[] = [];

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

const years = new Map<string, Map<string, string>>();

/** The year's holidays, by date, for one nation. */
function holidaysOf(year: number, nation: Nation): Map<string, string> {
  const key = `${nation} ${year}`;
  const known = years.get(key);
  if (known) return known;
  const scotland = nation === 'scotland';
  const ireland = nation === 'northern-ireland';
  const sunday = easter(year);
  const days: [Date, string][] = [
    [utc(year, 1, 1), 'New Year’s Day'],
    ...(scotland ? ([[utc(year, 1, 2), '2nd January']] as [Date, string][]) : []),
    ...(ireland ? ([[utc(year, 3, 17), 'St Patrick’s Day']] as [Date, string][]) : []),
    [plus(sunday, -2), 'Good Friday'],
    ...(scotland ? [] : ([[plus(sunday, 1), 'Easter Monday']] as [Date, string][])),
    [firstMonday(year, 5), 'Early May bank holiday'],
    [lastMonday(year, 5), 'Spring bank holiday'],
    ...(ireland ? ([[utc(year, 7, 12), 'Battle of the Boyne']] as [Date, string][]) : []),
    [scotland ? firstMonday(year, 8) : lastMonday(year, 8), 'Summer bank holiday'],
    ...(scotland ? ([[utc(year, 11, 30), 'St Andrew’s Day']] as [Date, string][]) : []),
    [utc(year, 12, 25), 'Christmas Day'],
    [utc(year, 12, 26), 'Boxing Day'],
  ];
  const found = new Map(days.map(([date, name]) => [iso(date), name]));
  // One at a weekend is moved to the next weekday that isn't a holiday already. The day itself still counts here: no
  // takeaway keeps its usual Saturday on Christmas Day.
  for (const [date, name] of days) {
    if (!isWeekend(date)) continue;
    let moved = date;
    while (isWeekend(moved) || found.has(iso(moved))) moved = plus(moved, 1);
    found.set(iso(moved), `${name} (substitute day)`);
  }
  for (const { date, name, nations } of ONE_OFF) if (date.startsWith(`${year}-`) && (!nations || nations.includes(nation))) found.set(date, name);
  years.set(key, found);
  return found;
}

/** The bank holiday on a date where the postcode is ("Boxing Day (substitute day)"), or null on any other day. */
export function bankHoliday(date: string, postcode?: string): string | null {
  return holidaysOf(Number(date.slice(0, 4)), nationOf(postcode)).get(date) ?? null;
}

/** The next bank holidays where the postcode is, from a date on. */
export function nextBankHolidays(from: string, postcode: string | undefined, count: number): { date: string; name: string }[] {
  const year = Number(from.slice(0, 4));
  return [year, year + 1]
    .flatMap((y) => [...holidaysOf(y, nationOf(postcode))].map(([date, name]) => ({ date, name })))
    .filter((holiday) => holiday.date >= from)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, count);
}
