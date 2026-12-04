'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { errorMessage } from '@/lib/api';
import { track } from '@/lib/analytics';
import { locate, setLocation, useSavedLocation } from '@/lib/location';
import { goTo } from '@/lib/navigate';
import { ChevronDownIcon, PinIcon } from './icons';

/**
 * The visitor's area in the header ("Leeds LS6 ▾"). Opening it lets them change it, by postcode or their
 * current location, which takes them to offers there.
 */
export default function LocationPill({ compact = false }: { compact?: boolean }) {
  const saved = useSavedLocation();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [postcode, setPostcode] = useState('');
  const [busy, setBusy] = useState<'postcode' | 'gps' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  // Phones: a long place ("Manchester M14") shows just its district ("M14") so it fits beside the logo
  const label = !saved ? (compact ? 'Location' : 'Set location') : compact && saved.label.length > 10 ? saved.label.split(' ').pop()! : saved.label;

  // Close on a click outside or Escape
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  async function byPostcode(e: React.FormEvent) {
    e.preventDefault();
    if (!postcode.trim()) return;
    setBusy('postcode');
    setError(null);
    try {
      const place = await locate({ postcode });
      setLocation({ label: place.label, postcode: place.postcode });
      track('postcode_search', { postcodeArea: place.area, metadata: { from: 'location_pill' } });
      setOpen(false);
      setPostcode('');
      goTo(router, `/offers?postcode=${encodeURIComponent(place.postcode)}`);
    } catch (err) {
      setError(errorMessage(err, 'We couldn’t find that postcode'));
    } finally {
      setBusy(null);
    }
  }

  function byGps() {
    if (!navigator.geolocation) return setError('Your browser can’t share your location. Enter a postcode instead.');
    setBusy('gps');
    setError(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude: lat, longitude: lng } = pos.coords;
        const place = await locate({ lat, lng }).catch(() => null);
        setLocation({ label: place?.label || 'Near you', area: place?.area, lat, lng });
        track('postcode_search', { metadata: { method: 'geolocation', from: 'location_pill' } });
        setBusy(null);
        setOpen(false);
        goTo(router, `/offers?lat=${lat}&lng=${lng}`);
      },
      () => {
        setBusy(null);
        setError('We couldn’t get your location. Enter a postcode instead.');
      },
      { timeout: 8000 },
    );
  }

  return (
    <div ref={box} className="relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`inline-flex items-center gap-1.5 max-w-full rounded-full bg-white/10 hover:bg-white/15 text-white font-bold cursor-pointer transition-colors ${
          compact ? 'text-[13px] px-3 py-1.5' : 'text-[14px] px-3.5 py-2'
        }`}
      >
        <PinIcon className="w-4 h-4 flex-none text-sun" />
        <span className={`truncate ${compact ? 'max-w-[6.5rem]' : 'max-w-[10rem]'}`}>{label}</span>
        {/* Phones: the header is tight, so the pin alone marks it as something to tap */}
        {!compact && <ChevronDownIcon className={`w-3.5 h-3.5 flex-none transition-transform ${open ? 'rotate-180' : ''}`} />}
      </button>
      {open && (
        <div role="dialog" aria-label="Choose your location" className={`absolute top-full mt-2 z-50 w-72 max-w-[calc(100vw-2rem)] bg-card text-ink border border-line rounded-2xl shadow-lg p-4 ${compact ? '-left-16 sm:left-0' : 'left-0'}`}>
          <form onSubmit={byPostcode} className="flex flex-col gap-2">
            <label htmlFor="location-postcode" className="text-[13px] font-extrabold">
              Show offers near
            </label>
            <div className="flex gap-2">
              <input
                id="location-postcode"
                autoFocus
                value={postcode}
                onChange={(e) => setPostcode(e.target.value)}
                placeholder="Postcode, e.g. LS6 1AA"
                autoComplete="postal-code"
                className="flex-1 min-w-0 border border-line rounded-xl px-3 py-2 text-[14px] font-bold outline-none focus:border-primary bg-surface"
              />
              <button type="submit" disabled={!!busy} className="btn-soft text-[13px] font-extrabold px-4 rounded-xl cursor-pointer disabled:opacity-60">
                {busy === 'postcode' ? '…' : 'Go'}
              </button>
            </div>
          </form>
          <button type="button" onClick={byGps} disabled={!!busy} className="mt-3 inline-flex items-center gap-2 text-[13.5px] font-bold text-primary hover:text-primary-dark cursor-pointer disabled:opacity-60">
            <PinIcon className="w-4 h-4" />
            {busy === 'gps' ? 'Finding you…' : 'Use my current location'}
          </button>
          {error && <p className="mt-2 text-[13px] font-bold text-danger">{error}</p>}
        </div>
      )}
    </div>
  );
}
