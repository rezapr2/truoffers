'use client';

import { useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { api } from '@/lib/api';
import { rememberAction } from '@/lib/pending-action';
import { announceFollow } from '@/lib/push';
import SignInSheet from './SignInSheet';
import { BellIcon, CheckIcon } from './icons';

/**
 * Follow a takeaway to hear about its new offers. Signed out, it opens the sign-in sheet right here and the follow
 * completes on its own once signed in (PendingActions), without leaving the page.
 */
export default function FollowButton({
  businessId,
  businessName,
  size = 'sm',
  className = '',
  onFollowed,
}: {
  businessId: string;
  businessName?: string;
  /** `lg`: the main action on the takeaway's profile, "Follow for deals" with a bell. */
  size?: 'sm' | 'lg';
  className?: string;
  /** After a follow made here (e.g. to offer the notification choices). Without it, the push prompt offers them. */
  onFollowed?: () => void;
}) {
  const { user, refresh } = useAuth();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const following = user?.followedBusinesses.includes(businessId) ?? false;

  async function toggle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!user) {
      rememberAction({ kind: 'follow', businessId, label: businessName });
      setAsking(true);
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      await api('/users/me/follow', {
        method: 'POST',
        body: JSON.stringify({ businessId }),
      });
      await refresh();
      if (!following) {
        if (onFollowed) onFollowed();
        else announceFollow(businessName);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        onClick={toggle}
        disabled={busy}
        aria-pressed={following}
        aria-label={businessName ? `${following ? 'Following' : 'Follow'} ${businessName}` : undefined}
        className={
          size === 'lg'
            ? `${className} inline-flex items-center justify-center gap-2 min-h-12 text-[15px] font-extrabold px-7 py-3.5 rounded-full border-[1.5px] transition-[background-color,color,transform] active:scale-95 cursor-pointer ${
                following ? 'border-primary bg-tint-blue text-primary' : 'border-primary bg-primary text-white hover:bg-primary-dark'
              }`
            : // The pill stays small; the ::before extends what a finger can hit to 44px tall
              `relative before:absolute before:content-[''] before:-inset-x-1 before:-inset-y-2.5 inline-flex items-center gap-1 text-[12px] font-extrabold px-3 py-1 rounded-full border-[1.5px] border-primary transition-[background-color,color,transform] active:scale-95 cursor-pointer flex-none ${
                following ? 'bg-primary text-cream' : 'text-primary hover:bg-primary hover:text-cream'
              }`
        }
      >
        {/* Keyed by state, so the icon pops in when it changes */}
        {size === 'lg' ? (
          following ? (
            <>
              <CheckIcon key="on" className="w-5 h-5 pop-in" /> Following
            </>
          ) : (
            <>
              <BellIcon key="off" className="w-5 h-5" /> Follow for deals
            </>
          )
        ) : following ? (
          <>
            <CheckIcon key="on" className="w-3.5 h-3.5 pop-in" /> Following
          </>
        ) : (
          '+ Follow'
        )}
      </button>
      <SignInSheet
        open={asking && !user}
        onClose={() => setAsking(false)}
        title="Sign in to get notified of new offers"
        subtitle={`Follow ${businessName ?? 'this takeaway'} and we’ll tell you the moment they post a new deal.`}
      />
    </>
  );
}
