'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import { track } from '@/lib/analytics';
import { useAuth } from '@/lib/auth-context';
import { claimHelpHref, shouldOfferCall, type OnboardingView } from '@/lib/onboarding';
import { useRecaptcha } from '@/lib/recaptcha';
import { useSite } from '@/lib/site';
import CodeInput from '../CodeInput';
import { Alert, btn } from '../ui';
import { PhoneIcon } from '../icons';

/**
 * Step 2: a code by text or call to the shop line proves the person can answer it. For a verified Foodbell store the
 * code goes to the owner's number there instead, and that completes the verification.
 */
export default function PhoneStep({
  token,
  view,
  onView,
  onChangeBusiness,
}: {
  token: string;
  view: OnboardingView;
  onView: (view: OnboardingView) => void;
  onChangeBusiness: () => void;
}) {
  const { user } = useAuth();
  const site = useSite();
  const { ref: captchaRef, token: captchaToken, failed: captchaFailed, required: captchaRequired, reset: resetCaptcha } = useRecaptcha(user ? undefined : site?.recaptchaSiteKey);
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offerCall, setOfferCall] = useState(false);
  const check = view.phoneCheck;
  const business = view.business;
  const [useShop, setUseShop] = useState(view.codeTo === 'shop');
  const foodbell = useShop ? null : view.foodbell;
  const to = foodbell ? 'foodbell' : 'shop';
  const sent = !!check.sentAt && view.codeTo === to;
  const landline = (foodbell ?? check).canText === false;
  const lastDigits = (hint?: string | null) => hint?.replace(/^•+\s*/, '');

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function send(channel: 'sms' | 'call') {
    setBusy(channel);
    setError(null);
    setOfferCall(false);
    try {
      const res = await api<{ devCode?: string }>(`/onboarding/${token}/phone/send`, {
        method: 'POST',
        body: JSON.stringify({ channel, to, recaptchaToken: captchaToken ?? undefined }),
      });
      setDevCode(res.devCode ?? null);
      setCode('');
      setWait(30);
      onView(await api<OnboardingView>(`/onboarding/${token}`));
    } catch (err) {
      setError(errorMessage(err));
      setOfferCall(channel === 'sms' && shouldOfferCall(err));
    } finally {
      setBusy(null);
      resetCaptcha();
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy('verify');
    setError(null);
    setOfferCall(false);
    try {
      const next = await api<OnboardingView>(`/onboarding/${token}/phone/verify`, { method: 'POST', body: JSON.stringify({ code }) });
      track('claim_start', { businessId: business?._id, metadata: { step: 'phone_verified', via: 'onboarding' } });
      onView(next);
    } catch (err) {
      setError(errorMessage(err));
      setCode('');
      onView(await api<OnboardingView>(`/onboarding/${token}`).catch(() => view));
    } finally {
      setBusy(null);
    }
  }

  const needsCaptcha = captchaRequired && !captchaToken;
  const cannotSend = !!busy || wait > 0 || check.sendsLeft < 1 || needsCaptcha;
  const callAgain = sent && check.channel === 'call';
  const textButton = (
    <button type="button" className={landline ? btn.secondary : btn.primary} disabled={cannotSend} onClick={() => send('sms')}>
      {!landline && <PhoneIcon className="w-4 h-4" />}
      {busy === 'sms' ? 'Sending…' : landline ? 'Try a text instead' : sent ? 'Text me a new code' : 'Text me a code'}
    </button>
  );
  const whom = foodbell ? 'me' : 'the shop';
  const callButton = (
    <button type="button" className={landline ? btn.primary : btn.secondary} disabled={cannotSend} onClick={() => send('call')}>
      {landline && <PhoneIcon className="w-4 h-4" />}
      {busy === 'call' ? 'Calling…' : `Call ${whom}${landline ? (callAgain ? ' again' : '') : ' instead'}`}
    </button>
  );

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="font-display text-2xl font-extrabold">{foodbell ? 'You’re already on Foodbell' : 'Verify the shop phone'}</h2>
        {foodbell ? (
          <p className="text-sm text-muted mt-1">
            {foodbell.storeName} is a verified Foodbell store. We’ll send a 6-digit code to the number Foodbell has for you, ending <strong className="text-ink">{lastDigits(foodbell.phoneHint)}</strong>. Enter it and your verification is complete: no documents, no waiting.
          </p>
        ) : (
          <p className="text-sm text-muted mt-1">
            {landline ? 'We’ll call the shop line ending ' : 'We’ll send a 6-digit code to the shop line ending '}
            <strong className="text-ink">{lastDigits(check.phoneHint)}</strong>
            {landline ? ' and read out a 6-digit code. Be at the shop, ready to answer, to prove the takeaway is yours.' : '. Answer it at the shop to prove the takeaway is yours.'}
          </p>
        )}
      </div>

      {business && (
        <div className="flex items-center gap-4 bg-surface rounded-2xl px-4 py-3">
          <div className="flex-1 min-w-0">
            <div className="font-extrabold truncate">
              {business.name}
              {business.isNew && <span className="ml-2 text-[11px] font-extrabold uppercase tracking-wide text-muted">New listing</span>}
            </div>
            <div className="text-[13px] text-muted truncate">{[business.address, business.town, business.postcode].filter(Boolean).join(', ')}</div>
          </div>
          <button type="button" onClick={onChangeBusiness} className={`${btn.link} text-sm flex-none`}>
            Change
          </button>
        </div>
      )}
      {business?.hasOwner && (
        <Alert tone="warning">Someone already runs this listing. If you prove the phone line, our team reviews who runs it and both of you are told.</Alert>
      )}

      {error && (
        <Alert
          tone="danger"
          action={
            offerCall && (
              <button type="button" className={btn.small} disabled={cannotSend} onClick={() => send('call')}>
                <PhoneIcon className="w-4 h-4" /> Call {whom}
              </button>
            )
          }
        >
          {error}
        </Alert>
      )}
      {devCode && <Alert tone="info">Development only: the code is {devCode}</Alert>}

      {captchaRequired && <div ref={captchaRef} />}
      {captchaFailed && <Alert tone="warning">The robot check didn’t load. Refresh the page and try again.</Alert>}

      <div className="flex gap-3 flex-wrap">
        {landline ? callButton : textButton}
        {landline ? textButton : callButton}
        {wait > 0 && <span className="self-center text-[13px] text-muted">You can ask again in {wait}s</span>}
      </div>

      {landline && <p className="text-[13px] text-muted -mt-2">Many landlines and 03 or 08 numbers can’t get texts, so a call works best.</p>}

      <Link href={claimHelpHref(business)} className={`${btn.link} text-sm self-start`}>
        Can’t use this number? Contact us
      </Link>

      {view.foodbell && (useShop || check.phoneHint) && (
        <button
          type="button"
          onClick={() => {
            setUseShop(!useShop);
            setCode('');
            setDevCode(null);
            setError(null);
          }}
          className={`${btn.link} text-sm self-start`}
        >
          {useShop ? 'Use my number on Foodbell and skip the extra checks' : `Can’t use that number? Send the code to the shop line ending ${lastDigits(check.phoneHint)}`}
        </button>
      )}

      {sent && (
        <form onSubmit={verify} className="flex flex-col gap-3 border-t border-line pt-5">
          <p className="text-sm text-ink-soft">
            {check.channel === 'call' ? `We’re calling ${foodbell ? 'you' : 'the shop'} now. Enter the code you hear.` : 'Enter the code from the text message.'} It works for 10 minutes.
          </p>
          <div className="max-w-xs">
            <CodeInput value={code} onChange={setCode} />
          </div>
          <div className="flex items-center gap-4 flex-wrap">
            <button type="submit" disabled={!!busy || code.length !== 6} className={btn.primary}>
              {busy === 'verify' ? 'Checking…' : 'Check code'}
            </button>
            <span className="text-[13px] text-muted">
              {check.attemptsLeft} {check.attemptsLeft === 1 ? 'try' : 'tries'} left · {check.sendsLeft} {check.sendsLeft === 1 ? 'code' : 'codes'} left to send
            </span>
          </div>
        </form>
      )}
    </div>
  );
}
