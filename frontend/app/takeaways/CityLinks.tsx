'use client';

import Link from 'next/link';
import { useState } from 'react';

// Three or four rows on a phone, however many cities there are
const SHOWN = 6;

/** The directory's links to each city's page, most takeaways first: the first few, and the rest on request. */
export default function CityLinks({ cities }: { cities: { name: string; slug: string; count: number }[] }) {
  const [all, setAll] = useState(false);
  if (!cities.length) return null;
  const chip = 'text-sm font-bold px-4 py-2.5 rounded-full transition-colors';

  return (
    <nav aria-label="Cities" className="flex gap-2.5 flex-wrap">
      {cities.map((c, i) => (
        <Link
          key={c.slug}
          href={`/takeaways/${encodeURIComponent(c.slug)}`}
          // The rest stay in the page while hidden, so search engines still follow them
          className={`${chip} bg-white/12 text-white hover:bg-white hover:text-brand-deep ${i >= SHOWN && !all ? 'hidden' : ''}`}
        >
          {c.name} · {c.count}
        </Link>
      ))}
      {cities.length > SHOWN && (
        <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className={`${chip} border border-white/30 text-leaf hover:text-sun`}>
          {all ? 'Show fewer' : `All ${cities.length} cities`}
        </button>
      )}
    </nav>
  );
}
