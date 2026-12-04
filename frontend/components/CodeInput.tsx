'use client';

import { inputClass } from './ui';

/** A 6-digit one-time code: digits only, large and spaced, and filled in by the phone's code suggestion. */
export default function CodeInput({
  value,
  onChange,
  label = '6-digit code',
  autoFocus = true,
}: {
  value: string;
  onChange: (code: string) => void;
  label?: string;
  autoFocus?: boolean;
}) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
      aria-label={label}
      inputMode="numeric"
      autoComplete="one-time-code"
      autoFocus={autoFocus}
      placeholder="000000"
      className={`${inputClass} font-display text-2xl tracking-[0.4em] text-center`}
    />
  );
}
