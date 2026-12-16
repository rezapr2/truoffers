'use client';

import { btn as chip } from '@/components/ui';
import type { CuisineSuggestion } from '@/lib/scraper-types';
import type { Category } from '@/lib/types';

export const MAX_CUISINES = 5;

// "Fish & Chips", "fish-and-chips" and "fish-chips" are one cuisine; so are "Burger" and "Burgers".
function comparable(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-and-/g, '-')
    .replace(/s$/, '');
}

export interface CuisineMatches {
  // The website's suggestions that are cuisines on TruOffers, by category id
  byCategory: Map<string, CuisineSuggestion>;
  // Suggestions with no cuisine on TruOffers yet
  unmatched: CuisineSuggestion[];
  // What to pre-select: the likely ones, strongest first
  likely: string[];
}

export function matchCuisines(suggestions: CuisineSuggestion[], categories: Category[]): CuisineMatches {
  const byCategory = new Map<string, CuisineSuggestion>();
  const unmatched: CuisineSuggestion[] = [];
  for (const suggestion of suggestions) {
    const key = comparable(suggestion.key);
    const category = categories.find((c) => comparable(c.slug) === key || comparable(c.name) === key);
    if (category && !byCategory.has(category._id)) byCategory.set(category._id, suggestion);
    else if (!category) unmatched.push(suggestion);
  }
  const likely = [...byCategory.entries()].filter(([, s]) => s.likely).map(([id]) => id).slice(0, MAX_CUISINES);
  return { byCategory, unmatched, likely };
}

function why(suggestion: CuisineSuggestion): string {
  return suggestion.evidence.map((e) => `“${e.text}”`).join(' · ');
}

/** The cuisines of a listing created from a website, with the ones the website points to marked. */
export default function CuisinePicker({
  categories,
  matches,
  selected,
  onChange,
}: {
  categories: Category[] | null;
  matches: CuisineMatches;
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const suggested = [...matches.byCategory.entries()];
  return (
    <div className="md:col-span-2 flex flex-col gap-2">
      <span className="text-[12px] font-extrabold">Cuisines (up to {MAX_CUISINES})</span>
      {!categories ? (
        <span className="text-[12px] font-semibold text-muted">Loading cuisines…</span>
      ) : (
        <div className="flex gap-1.5 flex-wrap">
          {categories.map((c) => {
            const on = selected.includes(c._id);
            const hint = matches.byCategory.get(c._id);
            return (
              <button
                type="button"
                key={c._id}
                title={hint ? `Found on the website: ${why(hint)}` : undefined}
                className={on ? chip.smallPrimary : chip.small}
                onClick={() => onChange(on ? selected.filter((id) => id !== c._id) : [...selected, c._id].slice(0, MAX_CUISINES))}
              >
                {c.emoji && <span aria-hidden>{c.emoji}</span>}
                {c.name}
                {hint && <span className={on ? 'opacity-80' : 'text-primary'}>· suggested</span>}
              </button>
            );
          })}
        </div>
      )}
      {suggested.length > 0 && (
        <ul className="text-[12px] font-semibold text-muted flex flex-col gap-0.5">
          {suggested.map(([id, s]) => (
            <li key={id} className="truncate" title={why(s)}>
              <span className="font-extrabold">{s.label}</span>
              {s.likely ? '' : ' (weak)'}: {why(s)}
            </li>
          ))}
        </ul>
      )}
      {matches.unmatched.length > 0 && (
        <span className="text-[12px] font-semibold text-muted">
          The website also mentions {matches.unmatched.map((s) => s.label).join(', ')}, which{' '}
          {matches.unmatched.length === 1 ? 'isn’t a cuisine' : 'aren’t cuisines'} on TruOffers yet.
        </span>
      )}
    </div>
  );
}
