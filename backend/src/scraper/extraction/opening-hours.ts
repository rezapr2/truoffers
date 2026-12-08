import type { CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';
import { CLOSED, Day, DAYS, OPEN_ALL_DAY, parseDay, RANGE_PATTERN, WeekHours } from '../../opening-hours/opening-hours';
import { collapse } from './text';

export interface FoundHours {
  hours: WeekHours;
  text: string;
  method: string;
}

// Fewer days than this is more likely a promotion or half a list than the takeaway's week
const MIN_DAYS = 5;
const MAX_TEXT = 300_000;
const WINDOW = 1_000;
const MAX_GAP_FIRST = 80;
const MAX_GAP = 40;

const NON_CONTENT = 'script, style, noscript, template, svg, iframe, select, option, textarea';
const BLOCK = 'p, li, h1, h2, h3, h4, h5, h6, dt, dd, tr, div, section, article, header, footer, address, ul, ol, table, br';
const INLINE = 'span, strong, b, em, time, td, th, a, label';

const DAY = String.raw`\b(?:mon|tues?|wed(?:nes|s)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?s?\b\.?`;
const DAY_SPAN = String.raw`${DAY}(?:\s?(?:[-–—]|to\b|until\b|till\b|through\b|thru\b)\s?${DAY})?`;
const ALL_WEEK = String.raw`(?:every\s?day|daily|(?:7|seven) days(?: (?:a|per) week)?)\b`;
const DAYS_PATTERN = String.raw`(?:${DAY_SPAN}(?:\s?(?:,|&|/|\+|and\b)\s?${DAY_SPAN})*|${ALL_WEEK}|weekdays\b|weekends\b)`;
const HOURS_PATTERN = String.raw`(?:${RANGE_PATTERN}(?:\s?(?:,|&|/|;|and\b)?\s?${RANGE_PATTERN})*|closed\b|(?:open )?24 ?hours\b)`;

// "Opening hours", "We're open", or "Open Monday to Sunday ..."
const HEADING = new RegExp(
  String.raw`\b(?:open(?:ing)?\s(?:hours?|times?)|hours\sof\s(?:opening|business|operation)|(?:business|trading|store|shop)\s(?:hours|times)|our\shours|hours|(?:we['’]?re|we\sare)\sopen|open(?=[\s:]{1,3}(?:${DAYS_PATTERN}|${RANGE_PATTERN})))`,
  'gi',
);
// Hours for something other than the takeaway being open, or only for now
const NOT_OPENING = /deliver|collect|pick.?up|lunch|breakfast|brunch|buffet|happy|offer|deal|discount|special|[%£]|christmas|xmas|new year|easter|holiday|ramadan|\beid\b|temporar|phone|office|last orders|booking/i;

const ANY_RANGE = new RegExp(RANGE_PATTERN, 'i');

/** The week in the order days run: "Friday to Monday" is four days. */
function daysIn(text: string): Day[] {
  const lower = text.toLowerCase();
  if (new RegExp(`^${ALL_WEEK}`).test(lower)) return [...DAYS];
  if (lower === 'weekdays') return DAYS.slice(0, 5);
  if (lower === 'weekends') return DAYS.slice(5);
  const out = new Set<Day>();
  for (const [span] of lower.matchAll(new RegExp(DAY_SPAN, 'g'))) {
    const [first, last = first] = [...span.matchAll(new RegExp(DAY, 'g'))].map(([d]) => dayIndex(d));
    spanOf(first, last).forEach((day) => out.add(day));
  }
  return [...out];
}

// "Mo", "mon" and "Monday" alike
const dayIndex = (name: string) => DAYS.findIndex((day) => day.startsWith(name.slice(0, 2).toLowerCase()));

function spanOf(first: number, last: number): Day[] {
  if (first < 0 || last < 0) return [];
  return Array.from({ length: ((last - first + 7) % 7) + 1 }, (_, i) => DAYS[(first + i) % 7]);
}

/** Enough of a week to show. Seven 24-hour days is a template's default, not a takeaway. */
function plausible(hours: WeekHours): WeekHours | null {
  const days = DAYS.filter((day) => hours[day]);
  if (days.length < MIN_DAYS || days.every((day) => hours[day] === OPEN_ALL_DAY || hours[day] === CLOSED)) return null;
  return Object.fromEntries(days.map((day) => [day, hours[day]]));
}

function textOf($: CheerioAPI, scope?: Element): string {
  const root = scope ? $(scope).clone() : $('body').clone();
  root.find(NON_CONTENT).remove();
  root.find('br').replaceWith('\n');
  root.find(BLOCK).each((_, el) => void $(el).prepend('\n').append('\n'));
  root.find(INLINE).each((_, el) => void $(el).append(' '));
  return root
    .text()
    .slice(0, MAX_TEXT)
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n[\n ]*/g, '\n');
}

/** The run of "days, hours" entries that starts near `start`. */
function readEntries(text: string, start: number, firstGap: number): { hours: WeekHours; end: number } | null {
  const window = text.slice(start, start + WINDOW);
  const entry = new RegExp(String.raw`(${DAYS_PATTERN})[\s:|–—-]{0,6}(?:(?:open|from)\b[\s:]{0,3})?(${HOURS_PATTERN})`, 'gi');
  const hours: WeekHours = {};
  let end = 0;
  for (const m of window.matchAll(entry)) {
    const gap = window.slice(end, m.index);
    // A time before the first day means the list is written the other way round
    if (gap.length > (end ? MAX_GAP : firstGap) || NOT_OPENING.test(gap) || (!end && ANY_RANGE.test(gap))) break;
    const value = parseDay(m[2], 'prose');
    if (!value) return null;
    for (const day of daysIn(m[1])) {
      if (hours[day] && hours[day] !== value) return null;
      hours[day] = value;
    }
    end = m.index + m[0].length;
  }
  if (!end) {
    const everyDay = new RegExp(String.raw`^open(?:ing (?:hours|times))?[\s:]{1,3}(${HOURS_PATTERN})\s?,?\s?(${DAYS_PATTERN})`, 'i').exec(window);
    const value = everyDay && daysIn(everyDay[2]).length === 7 ? parseDay(everyDay[1], 'prose') : null;
    if (!value) return null;
    DAYS.forEach((day) => (hours[day] = value));
    end = everyDay![0].length;
  }
  return { hours, end: start + end };
}

/**
 * Opening hours in a page's (or one branch's) visible text. Null when there are none, or when the page gives
 * different hours in different places and it isn't clear which are the takeaway's.
 */
export function hoursFromHtml($: CheerioAPI, scope?: Element): FoundHours | null {
  const microdata = scope ? [] : $('[itemprop="openingHours"]').toArray();
  if (microdata.length) {
    const values = microdata.map((el) => $(el).attr('content') ?? $(el).attr('datetime') ?? collapse($(el).text()));
    const hours = plausible(weekFromStrings(values));
    if (hours) return { hours, text: values.join('; '), method: 'html:microdata_hours' };
  }

  const text = textOf($, scope);
  const found: FoundHours[] = [];
  let readTo = 0;
  const add = (start: number, firstGap: number) => {
    const block = readEntries(text, start, firstGap);
    if (!block) return;
    readTo = block.end;
    const hours = plausible(block.hours);
    if (hours) found.push({ hours, text: collapse(text.slice(start, block.end)), method: 'html:opening_hours' });
  };
  for (const m of text.matchAll(HEADING)) {
    if (m.index < readTo) continue;
    // What comes before it in the same sentence: "Delivery hours", "Christmas opening times"
    const before = text.slice(Math.max(0, m.index - 80), m.index).split(/[\n.!?]/).pop() ?? '';
    if (NOT_OPENING.test(before)) continue;
    add(m.index, MAX_GAP_FIRST);
  }
  if (!found.length && scope) add(0, WINDOW);
  const distinct = new Set(found.map((f) => JSON.stringify(f.hours)));
  return distinct.size === 1 ? found[0] : null;
}

// ---- schema.org ----

// Both ways of listing a day's shifts may repeat it; a day that says two different things is left out
function weekFromShifts(shifts: Map<Day, Set<string>>): WeekHours {
  const week: WeekHours = {};
  for (const [day, values] of shifts) {
    const hours = parseDay([...values].join(', '), 'clock');
    if (hours) week[day] = hours;
  }
  return week;
}

function addShift(shifts: Map<Day, Set<string>>, days: Day[], value: string) {
  for (const day of days) shifts.set(day, (shifts.get(day) ?? new Set()).add(value));
}

/** "Mo-Fr 11:00-22:00", "Mo,We 09:00-12:00 14:00-18:00", "Sunday closed". */
function weekFromStrings(values: string[]): WeekHours {
  const entry = new RegExp(String.raw`\b([a-z]{2,9}(?:\s?[-–,]\s?[a-z]{2,9})*)[\s:]{1,3}(${HOURS_PATTERN})`, 'gi');
  const shifts = new Map<Day, Set<string>>();
  for (const value of values) {
    for (const m of value.slice(0, 1_000).matchAll(entry)) {
      for (const part of m[1].split(',')) {
        const [first, last = first] = part.split(/[-–]/).map((name) => dayIndex(name.trim()));
        addShift(shifts, spanOf(first, last), m[2]);
      }
    }
  }
  return weekFromShifts(shifts);
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);

/** schema.org `openingHoursSpecification` or `openingHours`. A day it doesn't mention stays unknown, not closed. */
export function hoursFromSchema(data: Record<string, any>): WeekHours | null {
  const shifts = new Map<Day, Set<string>>();
  for (const spec of list(data.openingHoursSpecification)) {
    const { dayOfWeek, opens, closes, validFrom, validThrough } = (spec ?? {}) as Record<string, unknown>;
    // Dated hours are for a holiday or a season
    if (!dayOfWeek || validFrom || validThrough) continue;
    const days = list(dayOfWeek).flatMap((d) => {
      const name = String((d as Record<string, unknown>)?.name ?? (d as Record<string, unknown>)?.['@id'] ?? d).replace(/^.*[/#]/, '');
      return /^public/i.test(name) ? [] : spanOf(dayIndex(name), dayIndex(name));
    });
    const [from, to] = [opens, closes].map((t) => String(t ?? '').replace(/^.*T/, '').replace(/(?:Z|[+-]\d{2}:?\d{2})$/, ''));
    // Google's rule for a closed day: no times, or midnight to midnight
    const closed = from === to && /^(?:0{0,2}(?::00){0,2})$/.test(from);
    addShift(shifts, days, closed ? CLOSED : `${from}-${to}`);
  }
  const week = shifts.size ? weekFromShifts(shifts) : weekFromStrings(list(data.openingHours).filter((v): v is string => typeof v === 'string'));
  return plausible(week);
}
