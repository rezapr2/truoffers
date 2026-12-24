// Offers start and end on UK calendar days, so dates are shown in UK time wherever the viewer is.
const UK = 'Europe/London';

export function ukDate(value: string | Date, options: Intl.DateTimeFormatOptions = {}): string {
  return new Date(value).toLocaleDateString('en-GB', { timeZone: UK, ...options });
}

// A date without its year when it falls in the current UK year ("25 Sept"), with it otherwise ("25 Sept 2029"),
// so a date long past or years ahead never reads as one this year.
export function ukDayMonth(value: string | Date, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }, now = new Date()): string {
  const sameYear = ukDate(value, { year: 'numeric' }) === ukDate(now, { year: 'numeric' });
  return ukDate(value, sameYear ? options : { ...options, year: 'numeric' });
}

// The UK calendar day of a timestamp, as YYYY-MM-DD for <input type="date">.
export function ukDateInputValue(value: string | Date): string {
  return new Date(value).toLocaleDateString('en-CA', { timeZone: UK });
}

// The UK time of a timestamp, as HH:MM for <input type="time">.
export function ukTimeInputValue(value: string | Date): string {
  return new Date(value).toLocaleTimeString('en-GB', { timeZone: UK, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

// The moment a UK calendar day (YYYY-MM-DD) reaches a time (HH:MM): the UK is on UTC, or an hour ahead in summer.
export function ukDateTime(day: string, time: string): Date {
  const utc = new Date(`${day}T${time}:00Z`);
  const summer = new Date(utc.getTime() - 3600_000);
  return ukDateInputValue(summer) === day && ukTimeInputValue(summer) === time ? summer : utc;
}

// The time of day an offer ends, or null when it runs to the end of its last day.
export function endTime(endsAt: string | Date): string | null {
  const time = ukTimeInputValue(endsAt);
  return time === '23:59' ? null : time;
}

// "Ends Friday" ("Ends Friday at 18:00") within the coming week, "Ends 31 Dec" further out, "Ends 25 Sept 2029" in
// another year.
export function endsLabel(endsAt: string | Date, now = new Date()): string {
  const days = (new Date(endsAt).getTime() - now.getTime()) / 86_400_000;
  if (days >= 6) return `Ends ${ukDayMonth(endsAt, undefined, now)}`;
  const time = endTime(endsAt);
  return `Ends ${ukDate(endsAt, { weekday: 'long' })}${time ? ` at ${time}` : ''}`;
}

// A calendar day stored as YYYY-MM-DD, formatted without any timezone shift.
export function calendarDate(value: string): string {
  const [year, month, day] = value.split('-');
  return `${day}/${month}/${year}`;
}
