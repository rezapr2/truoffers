export const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
export type Day = (typeof DAYS)[number];

/** Each day as the listing stores and shows it: "17:00–23:00", "12:00–14:00, 17:00–23:30", "Open 24 hours" or "Closed". */
export type WeekHours = Partial<Record<Day, string>>;

export const CLOSED = 'Closed';
export const OPEN_ALL_DAY = 'Open 24 hours';

const MIDNIGHT = 24 * 60;
const MAX_RANGES = 4;
// A guessed am or pm that keeps a takeaway open for longer or shorter than this is a wrong guess
const LONGEST_GUESS = 14 * 60;
const SHORTEST_GUESS = 3 * 60;

const TIME = String.raw`(?:(?:12\s?)?(?:noon|midday|midnight)\b|\d{4}(?!\d)|\d{1,2}(?:[:.]\d{2}){0,2}(?!\d)(?:\s?[ap]\.?m\b\.?)?)(?:\s?hrs?\b)?`;
/** "5pm - 11pm", "17.00 to 23.00", "12 noon – midnight" (no capture groups, for building other patterns). */
export const RANGE_PATTERN = String.raw`(?<![\d:.])${TIME}\s?(?:[-–—−]|to\b|until\b|till?\b)\s?${TIME}`;
const RANGE = new RegExp(String.raw`(?<![\d:.])(${TIME})\s?(?:[-–—−]|to\b|until\b|till?\b)\s?(${TIME})`, 'gi');

/**
 * How to read a time with no am or pm. `clock`: the 24-hour clock, as typed into our forms or written in structured
 * data. `prose`: a website's own wording, where "5 - 11" could be morning or evening and so isn't read at all.
 */
export type TimeStyle = 'clock' | 'prose';

interface Time {
  hour: number;
  minute: number;
  half?: 'am' | 'pm';
  // Can only mean one time of day
  sure: boolean;
  hasMinutes: boolean;
}

const minutesOf = (t: Time, half = t.half) => (half ? (t.hour % 12) + (half === 'pm' ? 12 : 0) : t.hour) * 60 + t.minute;
const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

function parseTime(raw: string): Time | null {
  const text = raw.toLowerCase().replace(/\s?hrs?$/, '').trim();
  if (/noon|midday/.test(text)) return { hour: 12, minute: 0, sure: true, hasMinutes: true };
  if (/midnight/.test(text)) return { hour: 0, minute: 0, sure: true, hasMinutes: true };
  const m = /^(\d{1,2}?)(?:[:.]?(\d{2}))?(?:[:.]\d{2})?\s?(?:([ap])\.?m\.?)?$/.exec(text);
  if (!m) return null;
  const minute = Number(m[2] ?? 0);
  let hour = Number(m[1]);
  if (hour > 24 || minute > 59 || (hour === 24 && minute > 0)) return null;
  if (hour === 24) hour = 0;
  // "17:00pm" is five o'clock written twice
  const half = m[3] && hour >= 1 && hour <= 12 ? (`${m[3]}m` as 'am' | 'pm') : undefined;
  return { hour, minute, half, sure: !!half || hour >= 13 || m[1].startsWith('0'), hasMinutes: m[2] !== undefined };
}

/** Minutes past midnight; a close at or after midnight is past 24:00. Null when it can't be read for certain. */
function parseRange(from: string, to: string, style: TimeStyle): [number, number] | null {
  const a = parseTime(from);
  const b = parseTime(to);
  if (!a || !b) return null;
  let open = minutesOf(a);
  let close = minutesOf(b);
  const length = () => (close - open + MIDNIGHT) % MIDNIGHT;
  if (!a.sure && b.half) {
    // "5-11pm": the same half of the day, unless that ends before it starts ("11-10pm" is 11am)
    if (a.hour === 12 && b.half === 'am') return null;
    open = minutesOf(a, b.half);
    if (open >= close) open = minutesOf(a, b.half === 'pm' ? 'am' : 'pm');
    if (length() > LONGEST_GUESS || length() < SHORTEST_GUESS) return null;
  } else if (a.half && !b.sure) {
    // "5pm-11": the next time the clock says eleven
    const ends = [minutesOf(b, 'am'), minutesOf(b, 'pm')].map((end) => ({ end, after: (end - open + MIDNIGHT) % MIDNIGHT || MIDNIGHT }));
    close = ends.sort((x, y) => x.after - y.after)[0].end;
  } else if (!a.sure || !b.sure) {
    if (style === 'clock' ? !a.hasMinutes || !b.hasMinutes : !a.sure && !b.sure) return null;
    // "5:00 - 00:00" on a website is five in the evening as likely as not
    if (style === 'prose' && ((!a.sure && a.hour < 7) || length() > LONGEST_GUESS)) return null;
  }
  if (open === close) return open === 0 ? [0, MIDNIGHT] : null;
  return [open, close < open ? close + MIDNIGHT : close];
}

/** One day's hours in the stored form, or null when they can't be read. */
export function parseDay(raw: string, style: TimeStyle): string | null {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (/^closed(?: all day)?\.?$/i.test(text)) return CLOSED;
  if (/^(?:open )?(?:24 ?(?:hours?|hrs?)|all day)$/i.test(text)) return OPEN_ALL_DAY;
  const found = [...text.matchAll(RANGE)];
  // Anything besides times and separators ("5pm - late") means something we'd lose
  if (!found.length || found.length > MAX_RANGES || text.replace(RANGE, ' ').replace(/\band\b|[\s,;&/|]/gi, '')) return null;
  const ranges: [number, number][] = [];
  for (const [, from, to] of found) {
    const range = parseRange(from, to, style);
    if (!range) return null;
    ranges.push(range);
  }
  ranges.sort((x, y) => x[0] - y[0]);
  if (ranges.some(([open], i) => i > 0 && open < ranges[i - 1][1])) return null;
  const last = ranges[ranges.length - 1];
  if (ranges.length > 1 && last[1] - MIDNIGHT > ranges[0][0]) return null;
  if (last[0] === 0 && last[1] >= MIDNIGHT - 1) return OPEN_ALL_DAY;
  return ranges.map(([open, close]) => `${hhmm(open)}–${hhmm(close)}`).join(', ');
}

/** The days that have hours, Monday first. */
export function weekOf(hours: unknown): WeekHours {
  const record = (hours ?? {}) as Record<string, unknown>;
  const week: WeekHours = {};
  for (const day of DAYS) {
    const value = record[day];
    if (typeof value === 'string' && value.trim()) week[day] = value.trim();
  }
  return week;
}

export function sameWeek(a: unknown, b: unknown): boolean {
  const left = weekOf(a);
  const right = weekOf(b);
  return DAYS.every((day) => left[day] === right[day]);
}

/**
 * Hours someone typed, tidied up ("5pm-11pm" becomes "17:00–23:00"), and the days that couldn't be read. A day that
 * is already stored that way is left alone, so older free-text hours don't block other edits.
 */
export function tidyWeek(typed: unknown, stored?: unknown): { hours: WeekHours; invalid: Day[] } {
  const before = weekOf(stored);
  const hours = weekOf(typed);
  const invalid: Day[] = [];
  for (const day of DAYS) {
    const value = hours[day];
    if (!value || value === before[day]) continue;
    const parsed = value.length <= 100 ? parseDay(value, 'clock') : null;
    if (parsed) hours[day] = parsed;
    else invalid.push(day);
  }
  return { hours, invalid };
}

/** Hours on one date (YYYY-MM-DD, UK) in place of the usual ones. */
export interface DateHours {
  date: string;
  hours: string;
}

/**
 * Holiday hours someone typed, tidied up and in date order, and the dates that can't be used: hours that can't be read,
 * a date that doesn't exist, or one listed twice. Those before `from` are over and left out.
 */
export function tidyHolidays(typed: DateHours[], from: string): { hours: DateHours[]; invalid: string[] } {
  const hours: DateHours[] = [];
  const invalid: string[] = [];
  for (const { date, hours: raw } of [...typed].sort((a, b) => a.date.localeCompare(b.date))) {
    if (date < from) continue;
    const parsed = parseDay(raw, 'clock');
    const day = new Date(`${date}T12:00:00Z`);
    const exists = !Number.isNaN(day.getTime()) && day.toISOString().startsWith(date);
    if (!parsed || !exists || hours.some((h) => h.date === date)) invalid.push(date);
    else hours.push({ date, hours: parsed });
  }
  return { hours, invalid };
}
