'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { track } from '@/lib/analytics';
import { locate, rememberPostcode, setLocation } from '@/lib/location';
import { goTo } from '@/lib/navigate';
import { addRecentSearch, clearRecentSearches, recentSearches, type RecentSearch } from '@/lib/recent-searches';
import { ClockIcon, CloseIcon, PinIcon, SearchIcon, StoreIcon } from './icons';

interface Suggestions {
  postcodes: string[];
  towns: { name: string; area: string }[];
  takeaways: { name: string; slug: string; town?: string; area?: string }[];
}

interface Option {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: 'pin' | 'store' | 'clock';
  go: () => void;
}

// A whole postcode or district; anything starting like one (letters then a digit) is treated as a postcode
const FULL_POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i;
const OUTWARD_CODE = /^[A-Z]{1,2}\d[A-Z\d]?$/i;
const POSTCODE_START = /^[A-Z]{1,2}\d/i;

const ICONS = { pin: PinIcon, store: StoreIcon, clock: ClockIcon };

/**
 * The site search: a postcode, a town or a takeaway's name, with suggestions as you type (postcodes from
 * postcodes.io) and your recent searches when it's empty. Postcodes are checked before leaving the page, so a
 * mistyped or unknown one gets a friendly message here instead of an empty results page.
 */
export default function SearchBox({
  size = 'lg',
  tone = 'light',
  align = 'start',
  defaultValue = '',
  initialError = null,
  showLocation = false,
  autoFocus = false,
  onDone,
  cancelLabel = 'Cancel',
  onCancel,
}: {
  size?: 'xl' | 'lg';
  /** `dark` sits on the green hero: yellow button, light helper text. */
  tone?: 'light' | 'dark';
  align?: 'start' | 'center';
  defaultValue?: string;
  /** A problem with the search that brought the visitor here (e.g. an unknown postcode in the link). */
  initialError?: string | null;
  showLocation?: boolean;
  autoFocus?: boolean;
  /** A search was chosen and its page is opening. */
  onDone?: () => void;
  /** With `onCancel`: a × in the field (and Escape) to leave it without searching. */
  cancelLabel?: string;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const listId = useId();
  const [text, setText] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<{ for: string; data: Suggestions } | null>(null);
  const [recent, setRecent] = useState<RecentSearch[]>([]);
  const [active, setActive] = useState(-1);
  const [error, setError] = useState<string | null>(initialError);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const autoFocused = useRef(autoFocus);

  // A new problem from the page (e.g. after a search) replaces whatever was showing
  const [shownInitial, setShownInitial] = useState(initialError);
  if (initialError !== shownInitial) {
    setShownInitial(initialError);
    setError(initialError);
  }

  // Suggestions, a moment after typing stops
  useEffect(() => {
    const q = text.trim();
    if (q.length < 2) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      api<Suggestions>(`/search/suggest?q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
        .then((data) => setSuggestions({ for: q, data }))
        .catch(() => {});
    }, 180);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [text]);

  function goPostcode(postcode: string, label = postcode) {
    rememberPostcode(postcode);
    addRecentSearch({ label, href: `/offers?postcode=${encodeURIComponent(postcode)}`, kind: 'postcode', postcode });
    track('postcode_search', { postcodeArea: postcode.split(' ')[0].toUpperCase() });
    finish(`/offers?postcode=${encodeURIComponent(postcode)}`, label);
  }

  function goTown(town: { name: string; area: string }) {
    setLocation({ label: `${town.name} ${town.area}`, postcode: town.area });
    addRecentSearch({ label: town.name, href: `/offers?postcode=${encodeURIComponent(town.area)}`, kind: 'town', postcode: town.area });
    track('postcode_search', { postcodeArea: town.area, metadata: { town: town.name } });
    finish(`/offers?postcode=${encodeURIComponent(town.area)}`, town.name);
  }

  function goTakeaway(t: { name: string; slug: string }) {
    addRecentSearch({ label: t.name, href: `/takeaway/${t.slug}`, kind: 'takeaway' });
    finish(`/takeaway/${t.slug}`, t.name);
  }

  function finish(href: string, label: string) {
    setText(label);
    setOpen(false);
    setError(null);
    goTo(router, href);
    onDone?.();
  }

  function showRecent() {
    setRecent(recentSearches());
    setOpen(true);
  }

  const q = text.trim();
  const data = suggestions && suggestions.for === q ? suggestions.data : null;
  const options: Option[] =
    q.length < 2
      ? recent.map((r, i) => ({
          id: `${listId}-r${i}`,
          group: 'Recent searches',
          label: r.label,
          hint: r.kind === 'takeaway' ? 'Takeaway' : r.kind === 'town' ? 'Town' : 'Postcode',
          icon: 'clock' as const,
          go: () => {
            if (r.postcode) setLocation({ label: r.label, postcode: r.postcode });
            addRecentSearch(r);
            finish(r.href, r.label);
          },
        }))
      : [
          ...(data?.postcodes ?? []).map((p, i) => ({
            id: `${listId}-p${i}`,
            group: 'Postcodes',
            label: p,
            hint: OUTWARD_CODE.test(p) ? `All of ${p}` : undefined,
            icon: 'pin' as const,
            go: () => goPostcode(p),
          })),
          ...(data?.towns ?? []).map((t, i) => ({
            id: `${listId}-t${i}`,
            group: 'Towns',
            label: t.name,
            hint: `Offers in and around ${t.name}`,
            icon: 'pin' as const,
            go: () => goTown(t),
          })),
          ...(data?.takeaways ?? []).map((t, i) => ({
            id: `${listId}-k${i}`,
            group: 'Takeaways',
            label: t.name,
            hint: [t.town, t.area].filter(Boolean).join(' '),
            icon: 'store' as const,
            go: () => goTakeaway(t),
          })),
        ];
  const showList = open && options.length > 0;

  /** Enter without picking a suggestion: work out what was meant, or say what's wrong. */
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (showList && active >= 0 && options[active]) return options[active].go();
    if (!q) return setError('Enter a postcode, town or takeaway name.');
    setBusy(true);
    setError(null);
    try {
      if (POSTCODE_START.test(q)) {
        if (!FULL_POSTCODE.test(q) && !OUTWARD_CODE.test(q)) {
          return setError('That doesn’t look like a UK postcode. Try one like LS6 1AA, or just LS6.');
        }
        try {
          const place = await locate({ postcode: q });
          return goPostcode(place.postcode, place.postcode);
        } catch (err) {
          if (err instanceof ApiError && err.status === 404) return setError(`We couldn’t find ${q.toUpperCase()}. Check the postcode and try again.`);
          throw err;
        }
      }
      const found = data ?? (await api<Suggestions>(`/search/suggest?q=${encodeURIComponent(q)}`));
      const lower = q.toLowerCase();
      const town = found.towns.find((t) => t.name.toLowerCase() === lower) ?? (found.takeaways.length === 0 ? found.towns[0] : undefined);
      if (town) return goTown(town);
      const exact = found.takeaways.find((t) => t.name.toLowerCase() === lower);
      if (exact || found.takeaways.length === 1) return goTakeaway(exact ?? found.takeaways[0]);
      if (found.takeaways.length > 1) {
        setSuggestions({ for: q, data: found });
        setOpen(true);
        return setError('Several takeaways match. Choose one from the list, or search a postcode or town.');
      }
      setError(`Nothing matches “${q}”. Try a postcode like LS6 1AA, a town, or a takeaway’s name.`);
    } catch {
      setError('Search isn’t working right now. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      if (!options.length) return;
      setActive((i) => (e.key === 'ArrowDown' ? (i + 1) % options.length : i <= 0 ? options.length - 1 : i - 1));
    } else if (e.key === 'Escape') {
      if (!showList) onCancel?.();
      setOpen(false);
      setActive(-1);
    }
  }

  function useMyLocation() {
    if (!navigator.geolocation) return setError('Your browser can’t share your location. Enter a postcode instead.');
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude: lat, longitude: lng } = pos.coords;
        const place = await locate({ lat, lng }).catch(() => null);
        setLocation({ label: place?.label || 'Near you', area: place?.area, lat, lng });
        track('postcode_search', { metadata: { method: 'geolocation' } });
        setLocating(false);
        goTo(router, `/offers?lat=${lat}&lng=${lng}`);
        onDone?.();
      },
      () => {
        setLocating(false);
        setError('We couldn’t get your location. Enter a postcode instead.');
      },
      { timeout: 8000 },
    );
  }

  const xl = size === 'xl';

  return (
    <div className={`relative z-20 ${xl ? 'max-w-2xl' : 'max-w-xl'} ${align === 'center' ? 'mx-auto text-center' : ''}`}>
      {/* The field and its suggestions: the list opens right under the field */}
      <div className="relative">
        <form
          onSubmit={submit}
          role="search"
          className={`field-shell flex gap-2 bg-card rounded-full items-center text-left ${tone === 'dark' ? 'field-shell-on-dark shadow-lg' : 'border border-line shadow-sm'} ${
            xl ? 'p-1.5 pl-5 md:p-2 md:pl-6' : 'p-1.5 pl-5'
          }`}
        >
          <SearchIcon className="w-5 h-5 text-muted flex-none" />
          <input
            ref={input}
            autoFocus={autoFocus}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setOpen(true);
              setActive(-1);
              setError(null);
            }}
            onFocus={() => {
              // Focused for them, not by them: leave what's under the field in reach until they click or type
              if (autoFocused.current) autoFocused.current = false;
              else showRecent();
            }}
            onClick={showRecent}
            onBlur={() => setOpen(false)}
            onKeyDown={onKeyDown}
            role="combobox"
            aria-label="Postcode, town or takeaway"
            aria-expanded={showList}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={showList && active >= 0 ? options[active]?.id : undefined}
            aria-invalid={!!error}
            aria-describedby={error ? `${listId}-error` : undefined}
            placeholder="Postcode, town or takeaway"
            autoComplete="off"
            className={`field-bare flex-1 min-w-0 border-none outline-none font-bold text-ink bg-transparent ${xl ? 'text-base md:text-lg' : 'text-base'}`}
          />
          {onCancel && (
            <button type="button" onClick={onCancel} aria-label={cancelLabel} title={cancelLabel} className="flex-none p-1.5 rounded-full text-muted hover:text-ink cursor-pointer">
              <CloseIcon className="w-4 h-4" />
            </button>
          )}
          <button
            type="submit"
            disabled={busy}
            className={`${tone === 'dark' ? 'btn-sun' : 'btn-soft'} font-extrabold rounded-full cursor-pointer flex-none disabled:opacity-70 ${
              xl ? 'text-[15px] px-5 py-3.5 md:text-base md:px-8 md:py-4' : 'text-[15px] px-6 py-3'
            }`}
          >
            {busy ? 'Searching…' : 'Find offers'}
          </button>
        </form>

        {showList && (
          <ul
            id={listId}
            role="listbox"
            aria-label="Suggestions"
            className="absolute left-0 right-0 top-full mt-2 bg-card text-ink text-left border border-line rounded-2xl shadow-lg p-1.5 max-h-[22rem] overflow-y-auto"
          >
            {options.map((o, i) => {
              const Icon = ICONS[o.icon];
              const heading = i === 0 || options[i - 1].group !== o.group;
              return (
                <li key={o.id} role="presentation">
                  {heading && (
                    <div className="flex items-center justify-between px-3 pt-2.5 pb-1 text-[11px] font-extrabold uppercase tracking-wide text-muted">
                      {o.group}
                      {o.group === 'Recent searches' && (
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            clearRecentSearches();
                            setRecent([]);
                          }}
                          className="normal-case tracking-normal text-[12px] font-bold text-primary cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  )}
                  <div
                    id={o.id}
                    role="option"
                    aria-selected={i === active}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActive(i)}
                    onClick={o.go}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-xl cursor-pointer ${i === active ? 'bg-surface' : ''}`}
                  >
                    <Icon className="w-4 h-4 text-muted flex-none" />
                    <span className="font-bold text-[14.5px] truncate">{o.label}</span>
                    {o.hint && <span className="ml-auto text-[12.5px] text-muted truncate pl-2">{o.hint}</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {error && (
        <p id={`${listId}-error`} role="alert" className="mt-3 inline-block bg-card text-danger-dark border border-danger/25 rounded-xl px-4 py-2 text-[13.5px] font-bold text-left">
          {error}
        </p>
      )}

      {showLocation && (
        <div className={error ? 'mt-2' : ''}>
          <button
            type="button"
            onClick={useMyLocation}
            disabled={locating}
            className={`mt-3.5 text-sm font-bold cursor-pointer disabled:opacity-60 ${tone === 'dark' ? 'text-leaf hover:text-sun' : 'text-primary hover:text-primary-dark'}`}
          >
            {locating ? 'Locating…' : 'Use my current location'}
          </button>
        </div>
      )}
    </div>
  );
}
