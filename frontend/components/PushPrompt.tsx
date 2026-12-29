'use client';

import { useEffect, useState } from 'react';
import { track } from '@/lib/analytics';
import { DEALS_ON_EVENT, dismissPushPrompt, enablePush, FOLLOWED_EVENT, needsInstallForPush, pushPromptWillShow } from '@/lib/push';
import { BellIcon, CheckIcon, ShareIcon } from './icons';

type State =
  | { kind: 'ask' | 'install'; deals: boolean; businessName?: string }
  | { kind: 'done'; text: string; ok: boolean };

/**
 * The only place the site asks for notification permission: right after someone follows a takeaway or says yes to
 * deals near them, as a small card ("Get a notification when they post?"). The browser's own permission dialog opens from its button, never on
 * its own. "Not now" waits 30 days before asking again. On an iPhone in Safari it explains Add to Home Screen.
 */
export default function PushPrompt() {
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onYes = (e: Event) => {
      const deals = e.type === DEALS_ON_EVENT;
      const businessName = (e as CustomEvent<{ businessName?: string } | null>).detail?.businessName;
      void pushPromptWillShow().then((show) => {
        if (!show) return;
        const kind = needsInstallForPush() ? 'install' : 'ask';
        setState({ kind, deals, businessName });
        track('push_prompt_shown', { metadata: { kind, after: deals ? 'deals' : 'follow' } });
      });
    };
    window.addEventListener(FOLLOWED_EVENT, onYes);
    window.addEventListener(DEALS_ON_EVENT, onYes);
    return () => {
      window.removeEventListener(FOLLOWED_EVENT, onYes);
      window.removeEventListener(DEALS_ON_EVENT, onYes);
    };
  }, []);

  useEffect(() => {
    if (state?.kind !== 'done') return;
    const t = setTimeout(() => setState(null), 5000);
    return () => clearTimeout(t);
  }, [state]);

  if (!state) return null;

  const notNow = () => {
    dismissPushPrompt();
    track('push_prompt_dismissed');
    setState(null);
  };

  async function turnOn(deals: boolean) {
    setBusy(true);
    try {
      const result = await enablePush();
      track('push_permission', { metadata: { result } });
      setState(
        result === 'on'
          ? { kind: 'done', ok: true, text: deals ? 'Notifications are on. Deals near you will show up on this device.' : 'Notifications are on. We’ll tell you the moment there’s a new offer.' }
          : result === 'denied'
            ? { kind: 'done', ok: false, text: 'Notifications are blocked for this site. You can allow them in your browser’s settings.' }
            : { kind: 'done', ok: false, text: 'This browser can’t show notifications. We’ll email you instead.' },
      );
      if (result !== 'on') dismissPushPrompt();
    } catch {
      setState({ kind: 'done', ok: false, text: 'We couldn’t turn notifications on. Please try again later.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role={state.kind === 'done' ? 'status' : 'dialog'}
      aria-live="polite"
      aria-labelledby={state.kind === 'done' ? undefined : 'push-prompt-title'}
      className="pop-in fixed z-[85] bottom-[calc(5rem+env(safe-area-inset-bottom))] lg:bottom-5 left-1/2 -translate-x-1/2 lg:left-auto lg:right-5 lg:translate-x-0 w-[calc(100%-2rem)] max-w-sm bg-ink text-white rounded-3xl shadow-lg p-5"
    >
      {state.kind === 'done' ? (
        <div className="flex items-start gap-3 text-sm font-bold">
          {state.ok && (
            <span className="w-6 h-6 rounded-full bg-verified flex items-center justify-center flex-none">
              <CheckIcon className="w-3.5 h-3.5" />
            </span>
          )}
          <span className="flex-1 pt-0.5">{state.text}</span>
        </div>
      ) : (
        <>
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-2xl bg-sun text-[#43310A] flex items-center justify-center flex-none">
              <BellIcon className="w-5 h-5" />
            </span>
            <div className="flex-1">
              <h2 id="push-prompt-title" className="text-[15px] font-extrabold leading-snug">
                {state.deals ? 'You’ll hear about deals near you' : state.businessName ? `You’re following ${state.businessName}` : 'You’re following them'}
              </h2>
              <p className="text-[13.5px] text-white/80 mt-1 leading-relaxed">
                {state.kind === 'ask' ? (
                  <>{state.deals ? 'Get them as notifications on this device? Otherwise we’ll email you.' : 'Get a notification the moment they post a new offer?'}</>
                ) : (
                  <>
                    To get notifications on this iPhone, add TruOffers to your Home Screen: tap{' '}
                    <ShareIcon className="inline w-4 h-4 -mt-0.5" />
                    <span className="sr-only">Share</span> then “Add to Home Screen”, and
                    open it from there. Until then we’ll email you.
                  </>
                )}
              </p>
            </div>
          </div>
          <div className="flex gap-2 mt-4 justify-end">
            <button type="button" onClick={notNow} className="min-h-11 px-4 rounded-full text-[13px] font-extrabold text-white/80 hover:text-white cursor-pointer">
              {state.kind === 'ask' ? 'Not now' : 'Got it'}
            </button>
            {state.kind === 'ask' && (
              <button type="button" onClick={() => void turnOn(state.deals)} disabled={busy} className="btn-sun min-h-11 px-5 rounded-full text-[13px] font-extrabold cursor-pointer disabled:opacity-60">
                {busy ? 'Turning on…' : 'Turn on'}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
