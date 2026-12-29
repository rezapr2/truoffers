import { nextBankHolidays, bankHoliday } from '@/lib/bank-holidays';
import { ukDateInputValue } from '@/lib/dates';
import { shortDay } from '@/lib/offer-display';
import type { HolidayHours } from '@/lib/types';
import { PlusIcon, TrashIcon } from './icons';
import { btn, inputClass } from './ui';

// About half a year of bank holidays to pick from
const SUGGESTED = 5;

/** Hours for one date each, in place of the usual ones, with the next bank holidays a tap away. */
export default function HolidayHoursFields({ value, postcode, onChange }: { value: HolidayHours[]; postcode: string; onChange: (value: HolidayHours[]) => void }) {
  const today = ukDateInputValue(new Date());
  const suggested = nextBankHolidays(today, postcode, SUGGESTED).filter((h) => !value.some((v) => v.date === h.date));
  const change = (index: number, fields: Partial<HolidayHours>) => onChange(value.map((row, i) => (i === index ? { ...row, ...fields } : row)));
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[12.5px] text-muted leading-snug">
        For bank holidays and any other day the usual hours don’t apply: 12:00–18:00, or Closed. On a bank holiday without them, the page says “Hours may differ today” instead of “Open now”.
      </p>
      {value.map((row, i) => (
        <div key={i} className="grid grid-cols-[1fr_auto] sm:grid-cols-[11rem_1fr_auto] gap-2 items-center">
          <input type="date" required min={today} aria-label="Date" value={row.date} onChange={(e) => change(i, { date: e.target.value })} className={`${inputClass} max-sm:col-span-2`} />
          <input
            required
            aria-label={row.date ? `Hours on ${shortDay(row.date)}` : 'Hours'}
            placeholder={`${(row.date && bankHoliday(row.date, postcode)) || 'Hours'}: 12:00–18:00 or Closed`}
            value={row.hours}
            onChange={(e) => change(i, { hours: e.target.value })}
            className={inputClass}
          />
          <button
            type="button"
            aria-label={row.date ? `Remove the hours on ${shortDay(row.date)}` : 'Remove this date'}
            className="flex items-center justify-center w-11 h-11 text-muted hover:text-danger cursor-pointer"
            onClick={() => onChange(value.filter((_, at) => at !== i))}
          >
            <TrashIcon className="w-4 h-4" />
          </button>
        </div>
      ))}
      <div className="flex gap-2 flex-wrap">
        {suggested.map(({ date, name }) => (
          <button type="button" key={date} className={btn.small} onClick={() => onChange([...value, { date, hours: '' }])}>
            <PlusIcon className="w-3.5 h-3.5" /> {name}, {shortDay(date)}
          </button>
        ))}
        <button type="button" className={btn.small} onClick={() => onChange([...value, { date: '', hours: '' }])}>
          <PlusIcon className="w-3.5 h-3.5" /> Another date
        </button>
      </div>
    </div>
  );
}
