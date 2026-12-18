'use client';

import { useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { api } from '@/lib/api';
import { rememberAction } from '@/lib/pending-action';
import SignInSheet from './SignInSheet';
import { HeartIcon } from './icons';

/**
 * Save or unsave an offer. Signed out, `toggle` remembers the save and opens the sign-in sheet (render `signIn`
 * somewhere); PendingActions saves it once they are in. The heart flips straight away and settles on the server's
 * answer.
 */
export function useSaveOffer(offerId: string, offerTitle?: string) {
  const { user, refresh } = useAuth();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [optimistic, setOptimistic] = useState<boolean | null>(null);
  const saved = optimistic ?? user?.savedOffers?.includes(offerId) ?? false;

  async function toggle() {
    if (busy) return;
    if (!user) {
      rememberAction({ kind: 'save', offerId, label: offerTitle });
      setAsking(true);
      return;
    }
    setBusy(true);
    setOptimistic(!saved);
    try {
      await api('/users/me/save-offer', { method: 'POST', body: JSON.stringify({ offerId }) });
      await refresh();
    } catch {
      /* the heart goes back to what the account says */
    } finally {
      setOptimistic(null);
      setBusy(false);
    }
  }

  const signIn = (
    <SignInSheet
      open={asking && !user}
      onClose={() => setAsking(false)}
      title="Sign in to save this offer"
      subtitle="Saved offers wait for you in your account, on any device."
    />
  );

  return { saved, busy, toggle, signIn };
}

/** Save an offer to find it later on the Saved page. Signed out, it asks you to sign in here and saves it after. */
export default function SaveOfferButton({ offerId, offerTitle }: { offerId: string; offerTitle?: string }) {
  const { saved, busy, toggle, signIn } = useSaveOffer(offerId, offerTitle);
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
        <HeartIcon className={`w-4 h-4 ${saved ? 'fill-current' : ''}`} />
        {saved ? 'Saved' : 'Save offer'}
      </button>
      {signIn}
    </>
  );
}

/**
 * The heart on its own, for an offer card's photo and the redeem sheet's header. Clicks stop here, so it never opens
 * the card underneath.
 */
export function SaveOfferHeart({ offerId, offerTitle, className = '' }: { offerId: string; offerTitle?: string; className?: string }) {
  const { saved, toggle, signIn } = useSaveOffer(offerId, offerTitle);
  return (
    <span className="contents" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={toggle}
        aria-pressed={saved}
        aria-label={saved ? 'Remove from saved offers' : 'Save offer'}
        title={saved ? 'Saved' : 'Save offer'}
        className={`flex items-center justify-center cursor-pointer transition-[color,transform] active:scale-90 ${
          saved ? 'text-tomato' : 'text-ink-soft hover:text-tomato'
        } ${className}`}
      >
        <HeartIcon key={saved ? 'on' : 'off'} className={`w-[18px] h-[18px] ${saved ? 'fill-current pop-in' : ''}`} />
      </button>
      {signIn}
    </span>
  );
}
