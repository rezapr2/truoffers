'use client';

import { useEffect, useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { takeAction } from '@/lib/pending-action';
import { announceFollow, pushPromptWillShow } from '@/lib/push';
import { CheckIcon } from './icons';

/**
 * Finishes what a visitor tapped before signing in (follow a takeaway, save an offer) as soon as they are signed in,
 * on whichever page they land, and says so. The follow and save endpoints toggle, so it only acts when the account
 * isn't following or saving it already.
 */
export default function PendingActions() {
  const { user, refresh } = useAuth();
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);

  useEffect(() => {
    if (!user) return;
    const action = takeAction();
    if (!action) return;
    void (async () => {
      try {
        if (action.kind === 'follow') {
          if (!user.followedBusinesses?.includes(action.businessId)) {
            await api('/users/me/follow', { method: 'POST', body: JSON.stringify({ businessId: action.businessId }) });
          }
          // The push prompt says "You’re following …" itself, so only one card shows
          if (await pushPromptWillShow()) announceFollow(action.label);
          else setMessage({ text: `You’re following ${action.label ?? 'this takeaway'}. We’ll tell you when they post a new offer.`, ok: true });
        } else {
          if (!user.savedOffers?.includes(action.offerId)) {
            await api('/users/me/save-offer', { method: 'POST', body: JSON.stringify({ offerId: action.offerId }) });
          }
          setMessage({ text: `Saved${action.label ? ` “${action.label}”` : ''}. Find it in your account.`, ok: true });
        }
        await refresh();
      } catch (err) {
        setMessage({ text: errorMessage(err, 'We couldn’t finish that. Please tap it again.'), ok: false });
      }
    })();
  }, [user, refresh]);

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 6000);
    return () => clearTimeout(t);
  }, [message]);

  if (!message) return null;
  return (
    <div
      role="status"
      className="fixed z-[80] bottom-[calc(5rem+env(safe-area-inset-bottom))] lg:bottom-4 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-md bg-ink text-white rounded-2xl shadow-lg px-5 py-3.5 flex items-start gap-3 text-sm font-bold"
    >
      {message.ok && (
        <span className="w-6 h-6 rounded-full bg-verified flex items-center justify-center flex-none">
          <CheckIcon className="w-3.5 h-3.5" />
        </span>
      )}
      <span className="flex-1 pt-0.5">{message.text}</span>
      <button type="button" onClick={() => setMessage(null)} aria-label="Dismiss" className="text-white/70 hover:text-white cursor-pointer px-1">
        ×
      </button>
    </div>
  );
}
