'use client';

import { useEffect, useState } from 'react';
import { CONSENT_EVENT, readConsent, saveConsent } from '@/lib/consent';

/** Change the analytics choice made in the cookie banner. */
export default function CookieSettings() {
  const [analytics, setAnalytics] = useState<boolean | null>(null);

  useEffect(() => {
    const sync = () => setAnalytics(readConsent()?.analytics ?? null);
    sync();
    window.addEventListener(CONSENT_EVENT, sync);
    return () => window.removeEventListener(CONSENT_EVENT, sync);
  }, []);

  const button = (on: boolean) =>
    `min-h-11 px-6 rounded-full text-[13.5px] font-extrabold border-[1.5px] border-brand-deep cursor-pointer transition-colors ${
      analytics === on ? 'bg-brand-deep text-white' : 'bg-card text-brand-deep hover:bg-leaf-soft'
    }`;

  return (
    <div className="bg-surface border border-line rounded-3xl p-6">
      <h2 className="text-lg font-extrabold mb-1">Your choice for analytics</h2>
      <p className="text-sm text-muted font-semibold mb-4" aria-live="polite">
        {analytics === null
          ? 'You haven’t chosen yet.'
          : analytics
            ? 'Accepted: we keep an anonymous visit ID while this tab is open.'
            : 'Rejected: nothing optional is stored on your device.'}
      </p>
      <div className="flex gap-2.5 flex-wrap">
        <button type="button" aria-pressed={analytics === false} onClick={() => saveConsent(false)} className={button(false)}>
          Reject analytics
        </button>
        <button type="button" aria-pressed={analytics === true} onClick={() => saveConsent(true)} className={button(true)}>
          Accept analytics
        </button>
      </div>
    </div>
  );
}
