'use client';

import { useId, useRef, useState } from 'react';
import { setLocation } from '@/lib/location';
import { checkPostcode, chooseCurrentLocation, choosePostcode, chooseTown, isDistrict, PlaceError, suggest, useSuggestions } from '@/lib/place-search';
import { addRecentSearch, recentSearches } from '@/lib/recent-searches';
import { ChevronDownIcon, ClockIcon, CloseIcon, LocateIcon, OffersIcon, PinIcon, PinSolidIcon, SearchIcon } from './icons';
import { useEscape } from './ui';

type IconType = (p: { className?: string }) => React.ReactNode;

/** One more choice under "Use current location", such as offers from everywhere. */
interface OtherChoice {
  label: string;
  hint: string;
  href: string;
  everywhere?: boolean;
}

/**
 * The place a page's offers are for ("📍 Leeds LS6 ▾"), once we know it. Tapping it opens a sheet to choose another:
 * by postcode or town, a recent one, or the visitor's current location. `onChoose` gets the offers page for it.
 */
export default function LocationSelector({ place, other, onChoose }: { place: string; other?: OtherChoice; onChoose: (href: string) => void }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Change location, now ${place}`}
        className="inline-flex items-center gap-2 max-w-full py-1.5 pr-1 rounded-lg text-[17px] font-bold cursor-pointer hover:text-primary transition-colors"
      >
        <PinSolidIcon className="w-6 h-6 -ml-0.5 flex-none text-primary" />
        <span className="truncate">{place}</span>
        <ChevronDownIcon className="w-5 h-5 flex-none" />
      </button>
      {open && <LocationSheet other={other} onChoose={onChoose} onClose={close} />}
    </>
  );
}

/** Fills the screen on phones, so the field and what's under it stay clear of the keyboard; a dialog on larger screens. */
function LocationSheet({ other, onChoose, onClose }: { other?: OtherChoice; onChoose: (href: string) => void; onClose: () => void }) {
  const id = useId();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'search' | 'gps' | null>(null);
  const [data] = useSuggestions(text);
  // Only ever rendered in the browser, once opened. Takeaways searched for before aren't places.
  const [recent] = useState(() => recentSearches().filter((r) => r.postcode));
  useEscape(onClose, true);

  const q = text.trim();
  const typing = q.length >= 2;

  function choose(href: string) {
    onChoose(href);
    onClose();
  }

  async function find(kind: 'search' | 'gps', lookUp: () => Promise<string>) {
    setBusy(kind);
    setError(null);
    try {
      choose(await lookUp());
    } catch (err) {
      setError(err instanceof PlaceError ? err.message : 'Search isn’t working right now. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!q) return setError('Enter a postcode or town.');
    void find('search', async () => {
      const postcode = await checkPostcode(q);
      if (postcode) return choosePostcode(postcode);
      const { towns } = data ?? (await suggest(q));
      const town = towns.find((t) => t.name.toLowerCase() === q.toLowerCase()) ?? towns[0];
      if (!town) throw new PlaceError(`We couldn’t find “${q}”. Try a postcode like LS6 1AA, or a town.`);
      return chooseTown(town);
    });
  }

  const places: { key: string; label: string; hint?: string; Icon: IconType; go: () => string }[] = typing
    ? [
        ...(data?.postcodes ?? []).map((p) => ({ key: `p-${p}`, label: p, hint: isDistrict(p) ? `All of ${p}` : undefined, Icon: PinIcon, go: () => choosePostcode(p) })),
        ...(data?.towns ?? []).map((t) => ({ key: `t-${t.name}`, label: t.name, hint: `In and around ${t.name}`, Icon: PinIcon, go: () => chooseTown(t) })),
      ]
    : recent.map((r) => ({
        key: r.href,
        label: r.label,
        hint: r.kind === 'town' ? 'Town' : 'Postcode',
        Icon: ClockIcon,
        go: () => {
          setLocation({ label: r.label, postcode: r.postcode });
          addRecentSearch(r);
          return r.href;
        },
      }));

  return (
    <div className="fixed inset-0 z-[60] sm:flex sm:items-center sm:justify-center sm:p-6" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`}>
      <button type="button" aria-label="Close" tabIndex={-1} onClick={onClose} className="hidden sm:block absolute inset-0 bg-ink/45 cursor-pointer" />
      <div className="relative w-full h-full sm:h-auto sm:max-w-lg sm:max-h-[min(92vh,40rem)] flex flex-col overflow-hidden bg-surface sm:rounded-3xl shadow-lg">
        <div className="flex-none bg-card border-b border-line px-5 sm:px-6 pt-5 sm:pt-6 pb-6">
          <div className="flex items-center justify-between gap-4 mb-5">
            <h2 id={`${id}-title`} className="font-display text-xl font-extrabold leading-snug">
              Select location
            </h2>
            <button type="button" onClick={onClose} aria-label="Close" className="w-10 h-10 rounded-full bg-surface flex items-center justify-center cursor-pointer flex-none">
              <CloseIcon className="w-5 h-5" />
            </button>
          </div>
          <form onSubmit={submit} role="search" className="field-shell flex items-center gap-3 h-14 px-4 rounded-2xl bg-surface">
            <SearchIcon className="w-5 h-5 text-muted flex-none" />
            <input
              autoFocus
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setError(null);
              }}
              aria-label="Postcode or town"
              aria-invalid={!!error}
              aria-describedby={error ? `${id}-error` : undefined}
              placeholder="Enter your postcode or town"
              autoComplete="off"
              enterKeyHint="go"
              className="field-bare flex-1 min-w-0 h-full border-none outline-none bg-transparent text-base font-bold text-ink"
            />
            {busy === 'search' && <span className="flex-none text-[13px] font-bold text-muted">Searching…</span>}
          </form>
          {error && (
            <p id={`${id}-error`} role="alert" className="mt-3 text-[13.5px] font-bold text-danger-dark">
              {error}
            </p>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-6 py-6 flex flex-col gap-3">
          {/* While typing, the matches take this place: anything lower would be behind a phone's keyboard */}
          {!typing && (
            <>
              <ChoiceCard
                Icon={LocateIcon}
                label="Use current location"
                hint={busy === 'gps' ? 'Finding you…' : 'Fetch your current location'}
                disabled={!!busy}
                onClick={() => void find('gps', chooseCurrentLocation)}
              />
              {other && <ChoiceCard Icon={other.everywhere ? OffersIcon : PinIcon} label={other.label} hint={other.hint} disabled={!!busy} onClick={() => choose(other.href)} />}
            </>
          )}
          {places.length > 0 && (
            <section aria-label={typing ? 'Matching places' : 'Recent places'} className={typing ? '' : 'mt-3'}>
              {!typing && <h3 className="text-[13px] font-extrabold text-muted mb-2">Recent places</h3>}
              <ul className="bg-card rounded-2xl shadow-sm divide-y divide-line overflow-hidden">
                {places.map(({ key, label, hint, Icon, go }) => (
                  <li key={key}>
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => choose(go())}
                      className="w-full flex items-center gap-3 px-4 py-3.5 text-left cursor-pointer hover:bg-tint-blue transition-colors disabled:opacity-60 focus-visible:-outline-offset-2"
                    >
                      <Icon className="w-5 h-5 text-muted flex-none" />
                      <span className="font-bold text-[15px] truncate">{label}</span>
                      {hint && <span className="ml-auto pl-2 text-[13px] text-muted truncate">{hint}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function ChoiceCard({ Icon, label, hint, disabled, onClick }: { Icon: IconType; label: string; hint: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="w-full flex items-center gap-4 p-4 rounded-2xl bg-card shadow-sm text-left cursor-pointer hover:bg-tint-blue transition-colors disabled:opacity-60"
    >
      <span className="w-11 h-11 flex-none rounded-xl border border-primary text-primary flex items-center justify-center">
        <Icon className="w-5 h-5" />
      </span>
      <span className="min-w-0">
        <span className="block font-extrabold text-[16px] leading-snug">{label}</span>
        <span className="block text-[14px] text-muted">{hint}</span>
      </span>
    </button>
  );
}
