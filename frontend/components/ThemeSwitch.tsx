'use client';

import { useEffect, useState } from 'react';
import { readTheme, saveTheme, THEME_EVENT, type ThemeChoice } from '@/lib/theme';

const OPTIONS: { value: ThemeChoice; label: string; icon: React.ReactNode }[] = [
  {
    value: 'system',
    label: 'Device',
    icon: (
      <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4.5" width="18" height="12" rx="2" />
        <path d="M8.5 20h7M12 16.5V20" />
      </svg>
    ),
  },
  {
    value: 'light',
    label: 'Light',
    icon: (
      <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
      </svg>
    ),
  },
  {
    value: 'dark',
    label: 'Dark',
    icon: (
      <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />
      </svg>
    ),
  },
];

/**
 * Light / dark / follow the device. `tone="dark"` is for the green top bar. `compact` shows icons only (labels stay
 * for screen readers).
 */
export default function ThemeSwitch({ tone = 'light', compact = false, className = '' }: { tone?: 'light' | 'dark'; compact?: boolean; className?: string }) {
  // Null until mounted: the stored choice is only readable in the browser
  const [choice, setChoice] = useState<ThemeChoice | null>(null);

  useEffect(() => {
    const sync = () => setChoice(readTheme());
    sync();
    window.addEventListener(THEME_EVENT, sync);
    return () => window.removeEventListener(THEME_EVENT, sync);
  }, []);

  const shell = tone === 'dark' ? 'bg-white/10' : 'bg-surface border border-line';
  const on = tone === 'dark' ? 'bg-white text-brand-deep' : 'bg-card text-ink shadow-sm';
  const off = tone === 'dark' ? 'text-leaf-soft/85 hover:text-white' : 'text-muted hover:text-ink';

  return (
    <div role="group" aria-label="Colour theme" className={`inline-flex items-center gap-0.5 rounded-full p-1 ${shell} ${className}`}>
      {OPTIONS.map((o) => {
        const selected = choice === o.value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={selected}
            aria-label={compact ? `${o.label} theme` : undefined}
            title={compact ? (o.value === 'system' ? 'Match my device' : `${o.label} mode`) : undefined}
            onClick={() => saveTheme(o.value)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-full font-bold text-[13px] cursor-pointer transition-colors ${
              compact ? 'w-8 h-8' : 'min-h-9 px-3'
            } ${selected ? on : off}`}
          >
            {o.icon}
            {!compact && o.label}
          </button>
        );
      })}
    </div>
  );
}
