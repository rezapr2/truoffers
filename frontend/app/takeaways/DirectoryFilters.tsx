'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition, type ReactNode } from 'react';
import { SearchIcon, CloseIcon } from '@/components/icons';
import { btn } from '@/components/ui';
import { directoryHref, type DirectoryQuery } from './directory-query';

const SORTS: { value: string; label: string; needsLocation?: boolean }[] = [
  { value: '', label: 'Recommended' },
  { value: 'nearest', label: 'Nearest', needsLocation: true },
  { value: 'rating', label: 'Top rated' },
  { value: 'offers', label: 'Most offers' },
];

/** Search by name, cuisine, "Verified only", "Has offers" and sort, above the directory's results. */
export default function DirectoryFilters({
  query,
  cuisines,
  hasLocation,
  total,
}: {
  query: DirectoryQuery;
  cuisines: { slug: string; name: string }[];
  hasLocation: boolean;
  total: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [text, setText] = useState(query.q);

  const go = (next: Partial<DirectoryQuery>) =>
    startTransition(() => router.push(directoryHref({ ...query, ...next }), { scroll: false }));

  const filtered = Boolean(query.q || query.category || query.verified || query.offers);

  return (
    <div className={`flex flex-col gap-3 mb-7 transition-opacity ${pending ? 'opacity-60' : ''}`} aria-busy={pending}>
      <div className="flex flex-col md:flex-row gap-2.5">
        <form
          role="search"
          className="relative flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            go({ q: text.trim() });
          }}
        >
          <SearchIcon className="w-5 h-5 text-muted absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Search takeaways by name or postcode"
            aria-label="Search takeaways by name or postcode"
            className="w-full bg-card border border-line rounded-full pl-12 pr-24 py-3 font-semibold text-[15px] placeholder:text-muted focus:border-primary outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {text && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setText('');
                if (query.q) go({ q: '' });
              }}
              className="absolute right-[4.75rem] top-1/2 -translate-y-1/2 p-1.5 rounded-full text-muted hover:text-ink cursor-pointer"
            >
              <CloseIcon className="w-4 h-4" />
            </button>
          )}
          <button type="submit" className="btn-soft absolute right-1.5 top-1/2 -translate-y-1/2 text-sm font-bold px-4 py-2 rounded-full cursor-pointer">
            Search
          </button>
        </form>
        <select
          value={query.category}
          onChange={(e) => go({ category: e.target.value })}
          aria-label="Cuisine"
          className="bg-card border border-line rounded-full pl-4 pr-8 py-3 text-sm font-bold cursor-pointer focus:border-primary outline-none md:w-52"
        >
          <option value="">All cuisines</option>
          {cuisines.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <Chip on={query.verified} onClick={() => go({ verified: !query.verified })}>
          <span aria-hidden="true">✓</span> Verified only
        </Chip>
        <Chip on={query.offers} onClick={() => go({ offers: !query.offers })}>
          Has offers
        </Chip>
        {filtered && (
          <button
            type="button"
            onClick={() => {
              setText('');
              go({ q: '', category: '', verified: false, offers: false });
            }}
            className={`${btn.link} text-sm px-1`}
          >
            Clear all
          </button>
        )}
        <span className="ml-auto text-sm text-muted font-semibold hidden sm:inline" aria-live="polite">
          {total} takeaway{total === 1 ? '' : 's'}
        </span>
        <label className="inline-flex items-center gap-2 text-sm font-bold">
          <span className="text-muted">Sort</span>
          <select
            value={query.sort}
            onChange={(e) => go({ sort: e.target.value })}
            className="bg-card border border-line rounded-full pl-4 pr-8 py-2.5 font-bold cursor-pointer focus:border-primary outline-none"
          >
            {SORTS.filter((o) => !o.needsLocation || hasLocation).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`inline-flex items-center gap-1.5 text-sm font-bold px-4 py-2.5 rounded-full border cursor-pointer transition-colors ${
        on ? 'border-primary bg-tint-blue text-primary' : 'border-line bg-card hover:border-primary'
      }`}
    >
      {children}
    </button>
  );
}
