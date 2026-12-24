'use client';

import { useEffect, useState } from 'react';

function pad(n: number) {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

/**
 * "02h 14m 52s" left, or "1d 05h 59m" while more than a day remains, then "Ended". The units are always shown:
 * 01:05:59 could be a day and five hours, or an hour and five minutes.
 * Starts blank so the server and the first client render agree. `label` ("Ends in") goes in front.
 */
export default function Countdown({ endsAt, size = 'sm', label }: { endsAt: string; size?: 'sm' | 'lg'; label?: string }) {
  const [parts, setParts] = useState<{ labels: string[]; values: string[] } | 'ended' | null>(null);

  useEffect(() => {
    function tick() {
      const ms = new Date(endsAt).getTime() - Date.now();
      if (ms <= 0) {
        setParts('ended');
        clearInterval(id);
        return;
      }
      const totalMinutes = ms / 60_000;
      if (totalMinutes >= 24 * 60) {
        setParts({
          labels: ['days', 'hrs', 'min'],
          values: [String(Math.floor(ms / 86_400_000)), pad((ms / 3_600_000) % 24), pad((ms / 60_000) % 60)],
        });
      } else {
        setParts({
          labels: ['hrs', 'min', 'sec'],
          values: [pad(ms / 3_600_000), pad((ms / 60_000) % 60), pad((ms / 1000) % 60)],
        });
      }
    }
    const id = setInterval(tick, 1000);
    tick();
    return () => clearInterval(id);
  }, [endsAt]);

  if (parts === 'ended') return <span className={`font-extrabold text-muted-2 ${size === 'lg' ? 'text-sm' : 'text-[12px]'}`}>Ended</span>;

  const values = parts?.values ?? ['--', '--', '--'];
  const labels = parts?.labels ?? ['hrs', 'min', 'sec'];

  return (
    <div className="flex items-center gap-1.5" role="timer" aria-label="Time left on this offer">
      {label && <span className={`font-extrabold ${size === 'lg' ? 'text-sm mr-1.5' : 'text-[12px] mr-0.5'}`}>{label}</span>}
      {values.map((v, i) => (
        <span
          key={labels[i]}
          title={labels[i]}
          className={`countdown-cell rounded-lg font-extrabold ${size === 'lg' ? 'text-[15px] px-2.5 py-1.5' : 'text-[12px] px-2 py-1'}`}
        >
          {v}
          <span className="ml-px font-bold text-muted">{labels[i][0]}</span>
        </span>
      ))}
    </div>
  );
}

