'use client';

import { useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { api } from '@/lib/api';
import { rememberAction } from '@/lib/pending-action';
import SignInSheet from './SignInSheet';
import { HeartIcon } from './icons';

/** Save an offer to find it later in your account. Signed out, it asks you to sign in here and saves it after. */
export default function SaveOfferButton({ offerId, offerTitle }: { offerId: string; offerTitle?: string }) {
  const { user, refresh } = useAuth();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const saved = user?.savedOffers?.includes(offerId) ?? false;

  async function toggle() {
    if (!user) {
      rememberAction({ kind: 'save', offerId, label: offerTitle });
      setAsking(true);
      return;
    }
    setBusy(true);
    try {
      await api('/users/me/save-offer', { method: 'POST', body: JSON.stringify({ offerId }) });
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        aria-pressed={saved}
        className={`inline-flex items-center gap-2 text-sm font-bold px-4 py-2 rounded-full border cursor-pointer transition-colors ${
          saved ? 'border-tomato/40 bg-tomato-soft/40 text-tomato' : 'border-line bg-card hover:border-tomato hover:text-tomato'
        }`}
      >
        <HeartIcon className="w-4 h-4" />
        {saved ? 'Saved' : 'Save offer'}
      </button>
      <SignInSheet
        open={asking && !user}
        onClose={() => setAsking(false)}
        title="Sign in to save this offer"
        subtitle="Saved offers wait for you in your account, on any device."
      />
    </>
  );
}
