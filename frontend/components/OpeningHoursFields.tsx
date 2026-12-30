import type { Business, HoursSource } from '@/lib/types';
import { Field, inputClass } from './ui';

export const WEEK = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

/** The edited week to send, or undefined when nothing changed: sending it back would mark collected hours as typed in. */
export function editedHours(edited: Record<string, string>, loaded: Business['openingHours']): Record<string, string> | undefined {
  const value = (hours: Record<string, string> | undefined, day: string) => hours?.[day]?.trim() ?? '';
  if (WEEK.every((day) => value(edited, day) === value(loaded, day))) return undefined;
  return Object.fromEntries(WEEK.filter((day) => value(edited, day)).map((day) => [day, value(edited, day)]));
}

const SOURCE_NOTE: Record<HoursSource, string> = {
  website: 'Found on the takeaway’s website and kept up to date. Once you change them, yours stay.',
  google: 'From the takeaway’s Google listing and kept up to date. Once you change them, yours stay.',
  foodbell: 'From the takeaway’s Foodbell site. Change them in Foodbell: changes made here are replaced when it next syncs.',
  manual: 'Clear every day to use the hours on the takeaway’s website or Google listing again.',
};
const EMPTY_NOTE = 'Leave every day empty and we’ll use the hours on the takeaway’s website or Google listing, if we find them.';

/** A box per day, and where the hours came from. `note`: in place of that. */
export default function OpeningHoursFields({ hours, source, note, onChange }: { hours: Record<string, string>; source?: HoursSource; note?: string; onChange: (hours: Record<string, string>) => void }) {
  const empty = WEEK.every((day) => !hours[day]?.trim());
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[12.5px] text-muted leading-snug">
        Use the 24-hour clock, with a comma between two sittings: 12:00–14:00, 17:00–23:00. {note ?? (empty ? EMPTY_NOTE : SOURCE_NOTE[source ?? 'manual'])}
      </p>
      <div className="grid sm:grid-cols-2 gap-3">
        {WEEK.map((day) => (
          <Field key={day} label={<span className="capitalize">{day}</span>}>
            <input value={hours[day] ?? ''} onChange={(e) => onChange({ ...hours, [day]: e.target.value })} placeholder="17:00–23:00 or Closed" className={inputClass} />
          </Field>
        ))}
      </div>
    </div>
  );
}
