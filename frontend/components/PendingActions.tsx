'use client';

import { useEffect, useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { takeDealsYes, turnOnDeals, type DealsYes } from '@/lib/deal-alerts';
import { takeAction, type PendingAction } from '@/lib/pending-action';
import { announceDealsOn, announceFollow, pushPromptWillShow } from '@/lib/push';
import type { User } from '@/lib/types';
import { CheckIcon } from './icons';

interface Message {
  text: string;
  ok: boolean;
}

/** Null when the push prompt says it instead ("You’re following …"). */
async function finishAction(action: PendingAction, user: User): Promise<Message | null> {
  try {
    if (action.kind === 'follow') {
      if (!user.followedBusinesses?.includes(action.businessId)) {
        await api('/users/me/follow', { method: 'POST', body: JSON.stringify({ businessId: action.businessId }) });
      }
      if (await pushPromptWillShow()) {
        announceFollow(action.label);
        return null;
      }
      return { text: `You’re following ${action.label ?? 'this takeaway'}. We’ll tell you when they post a new offer.`, ok: true };
    }
    if (!user.savedOffers?.includes(action.offerId)) {
      await api('/users/me/save-offer', { method: 'POST', body: JSON.stringify({ offerId: action.offerId }) });
    }
    return { text: `Saved${action.label ? ` “${action.label}”` : ''}. Find it in Saved.`, ok: true };
  } catch (err) {
    return { text: errorMessage(err, 'We couldn’t finish that. Please tap it again.'), ok: false };
  }
}

/** The yes to deals nearby they ticked on the sign-in form. Null when the push prompt says it instead. */
async function finishDeals(yes: DealsYes, user: User): Promise<Message | null> {
  if (user.localDeals) return null;
  const postcode = yes.postcode ?? user.postcode;
  try {
    if (!postcode) throw new Error('No postcode');
    await turnOnDeals({ ...yes, postcode });
    if (await pushPromptWillShow()) {
      announceDealsOn();
      return null;
    }
    return { text: `You’ll get alerts about deals near ${postcode}. Turn them off in your account.`, ok: true };
  } catch {
    return { text: 'We couldn’t turn on alerts about deals near you. You can do it in your account.', ok: false };
  }
}

/**
 * Finishes what a visitor did before signing in (follow a takeaway, save an offer, say yes to deals nearby) as soon as
 * they are signed in, on whichever page they land, and says so. The follow and save endpoints toggle, so it only acts
 * when the account isn't following or saving it already.
 */
export default function PendingActions() {
  const { user, refresh } = useAuth();
  const [message, setMessage] = useState<Message | null>(null);

  useEffect(() => {
    if (!user) return;
    const action = takeAction();
    const deals = takeDealsYes();
    if (!action && !deals) return;
    void (async () => {
      const said = [action && (await finishAction(action, user)), deals && (await finishDeals(deals, user))].filter((m) => !!m);
      // One card at a time: the push prompt says the rest itself
      if (said.length) setMessage({ text: said.map((m) => m.text).join(' '), ok: said.every((m) => m.ok) });
      await refresh().catch(() => {});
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
