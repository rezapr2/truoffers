'use client';

import { useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatPostcode, rememberPostcode } from '@/lib/location';
import { Alert, btn, Field, inputClass, Toggle } from './ui';

/**
 * Consent to deals that takeaways nearby pay to send ("Quiet-day alert"). Its own choice, off until turned on, and it
 * says who pays and how often. "Near" is the postcode on the account, asked for here when there isn't one.
 */
export default function LocalDealsToggle() {
  const { user, refresh } = useAuth();
  const [asking, setAsking] = useState(false);
  const [postcode, setPostcode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!user) return null;

  async function save(body: { localDeals: boolean; postcode?: string }) {
    setBusy(true);
    setError(null);
    try {
      await api('/users/me', { method: 'PATCH', body: JSON.stringify(body) });
      // The place the site searches from follows the account's postcode, and the other way round
      if (body.postcode) rememberPostcode(body.postcode);
      setAsking(false);
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Toggle
        checked={!!user.localDeals}
        disabled={busy}
        onChange={(on) => (on && !user.postcode ? setAsking(true) : void save({ localDeals: on }))}
        label="Deals from takeaways near me"
        hint={`Takeaways pay us to send these. You get at most 2 a week, by notification or email${user.postcode ? `, from around ${user.postcode}` : ''}.${user.emailVerified === false ? ' They start once you’ve confirmed your email.' : ''}`}
      />
      {asking && !user.localDeals && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save({ localDeals: true, postcode: formatPostcode(postcode) });
          }}
          className="flex flex-col gap-3 bg-surface rounded-2xl p-4"
        >
          <Field label="Your postcode">
            <input required autoFocus autoComplete="postal-code" maxLength={8} value={postcode} onChange={(e) => setPostcode(e.target.value)} placeholder="LS6 1AA" className={`${inputClass} uppercase max-w-xs`} />
          </Field>
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className={btn.primary}>
              {busy ? 'Saving…' : 'Turn on local deals'}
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
