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

// "Ends Friday" within the coming week, "Ends 31 Dec" further out, "Ends 25 Sept 2029" in another year.
export function endsLabel(endsAt: string | Date, now = new Date()): string {
  const days = (new Date(endsAt).getTime() - now.getTime()) / 86_400_000;
  return days < 6 ? `Ends ${ukDate(endsAt, { weekday: 'long' })}` : `Ends ${ukDayMonth(endsAt, undefined, now)}`;
}

// A calendar day stored as YYYY-MM-DD, formatted without any timezone shift.
export function calendarDate(value: string): string {
  const [year, month, day] = value.split('-');
  return `${day}/${month}/${year}`;
}
