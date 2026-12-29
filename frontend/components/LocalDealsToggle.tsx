'use client';

import { useState } from 'react';
import { ApiError, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { isPostcode, turnOffDeals, turnOnDeals, type DealsQuestion } from '@/lib/deal-alerts';
import { useApi } from '@/lib/hooks';
import { formatPostcode } from '@/lib/location';
import { announceDealsOn } from '@/lib/push';
import { Alert, btn, Field, inputClass, Toggle } from './ui';

/**
 * Consent to deals that takeaways nearby pay to send ("Quiet-day alert"). Its own choice, off until turned on, and it
 * says who pays and how often. "Near" is the postcode on the account, asked for here when there isn't one.
 */
export default function LocalDealsToggle() {
  const { user, refresh } = useAuth();
  const { data: asked, reload } = useApi<DealsQuestion>('/users/local-deals');
  const [asking, setAsking] = useState(false);
  const [postcode, setPostcode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!user) return null;
  const on = !!user.localDeals;

  async function save(change: () => Promise<unknown>, turnedOn: boolean) {
    setBusy(true);
    setError(null);
    try {
      await change();
      setAsking(false);
      await refresh();
      if (turnedOn) announceDealsOn();
    } catch (err) {
      // Reworded since the page opened: they read the new one and choose again
      if (err instanceof ApiError && err.code === 'wording_changed') await reload();
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  const turnOn = (at?: string) => save(() => turnOnDeals({ wording: asked!.wording, postcode: at }), true);

  return (
    <div className="flex flex-col gap-3">
      <Toggle
        checked={on}
        disabled={busy || (!on && !asked)}
        onChange={(next) => (!next ? void save(turnOffDeals, false) : user.postcode ? void turnOn() : setAsking(true))}
        label={asked?.question ?? 'Alerts about deals near you'}
        hint={[
          asked?.details,
          user.postcode && `“Near you” is around ${user.postcode}.`,
          user.emailVerified === false && 'They start once you’ve confirmed your email.',
        ]
          .filter(Boolean)
          .join(' ')}
      />
      {asking && !on && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (isPostcode(postcode)) void turnOn(formatPostcode(postcode));
            else setError('Enter a UK postcode, like LS6 1AA');
          }}
          className="flex flex-col gap-3 bg-surface rounded-2xl p-4"
        >
          <Field label="Your postcode" hint="So we know which takeaways are near you">
            <input required autoFocus autoComplete="postal-code" maxLength={8} value={postcode} onChange={(e) => setPostcode(e.target.value)} placeholder="LS6 1AA" className={`${inputClass} uppercase max-w-xs`} />
          </Field>
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className={btn.primary}>
              {busy ? 'Saving…' : 'Turn on deal alerts'}
            </button>
            <button type="button" onClick={() => setAsking(false)} className={btn.secondary}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
    </div>
  );
}
