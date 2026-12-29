'use client';

import { useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import { track } from '@/lib/analytics';
import { useApi } from '@/lib/hooks';
import { shouldOfferCall } from '@/lib/onboarding';
import type { ClaimView } from './ClaimWorkspace';
import CodeInput from './CodeInput';
import { Alert, btn, Card } from './ui';

type Options = { available: false } | { available: true; storeName: string; phoneHint: string; canText: boolean };

/**
 * The short way through verification for a takeaway that already runs on Foodbell: one code to the number Foodbell
 * has on file. Shows nothing when Foodbell has no matching verified store.
 */
export default function FoodbellVerify({ claimId, onVerified }: { claimId: string; onVerified: (claim: ClaimView) => void }) {
  const { data } = useApi<Options>(`/claims/${claimId}/foodbell`);
  const [sent, setSent] = useState<'sms' | 'call' | null>(null);
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [busy, setBusy] = useState<'sms' | 'call' | 'verify' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offerCall, setOfferCall] = useState(false);
  if (!data?.available) return null;

  async function send(channel: 'sms' | 'call') {
    setBusy(channel);
    setError(null);
    setOfferCall(false);
    try {
      const res = await api<{ devCode?: string }>(`/claims/${claimId}/foodbell/send`, { method: 'POST', body: JSON.stringify({ channel }) });
      setDevCode(res.devCode ?? null);
      setCode('');
      setSent(channel);
    } catch (err) {
      setError(errorMessage(err));
      setOfferCall(channel === 'sms' && shouldOfferCall(err));
    } finally {
      setBusy(null);
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy('verify');
    setError(null);
    setOfferCall(false);
    try {
      const claim = await api<ClaimView>(`/claims/${claimId}/foodbell/verify`, { method: 'POST', body: JSON.stringify({ code }) });
      if (claim.status === 'approved') track('claim_complete', { businessId: claim.business._id, metadata: { via: 'foodbell' } });
      onVerified(claim);
    } catch (err) {
      setError(errorMessage(err));
      setCode('');
    } finally {
      setBusy(null);
    }
  }

  // A landline can't get a text, so the call comes first
  const landline = data.canText === false;
  const textButton = (
    <button key="sms" className={landline ? btn.secondary : btn.primary} disabled={!!busy} onClick={() => send('sms')}>
      {busy === 'sms' ? 'Sending…' : landline ? 'Try a text instead' : sent ? 'Text me a new code' : 'Text me a code'}
    </button>
  );
  const callButton = (
    <button key="call" className={landline ? btn.primary : btn.secondary} disabled={!!busy} onClick={() => send('call')}>
      {busy === 'call' ? 'Calling…' : !landline ? 'Call me instead' : sent ? 'Call me again' : 'Call me with a code'}
    </button>
  );

  return (
    <Card className="border-primary bg-tint-blue/50 flex flex-col gap-4">
      <div>
        <h3 className="font-display text-lg font-extrabold">You’re already on Foodbell, so this takes one code</h3>
        <p className="text-sm text-ink-soft mt-1">
          {data.storeName} is a verified Foodbell store. Enter the code we {landline ? 'read out when we call' : 'send to'} the number Foodbell has for you, <strong>{data.phoneHint}</strong>, and your verification is complete. You can skip the steps below.
        </p>
      </div>
      {error && (
        <Alert
          tone="danger"
          action={
            offerCall && (
              <button type="button" className={btn.small} disabled={!!busy} onClick={() => send('call')}>
                Call me
              </button>
            )
          }
        >
          {error}
        </Alert>
      )}
      <div className="flex gap-2 flex-wrap">
        {landline ? [callButton, textButton] : [textButton, callButton]}
      </div>
      {devCode && <Alert tone="info">Development only: the code is {devCode}</Alert>}
      {sent && (
        <form onSubmit={verify} className="flex flex-col gap-3">
          <p className="text-sm text-ink-soft">{sent === 'call' ? 'We’re calling you now. Enter the code you hear.' : 'Enter the code from the text message.'} It works for 10 minutes.</p>
          <div className="max-w-xs">
            <CodeInput value={code} onChange={setCode} />
          </div>
          <button type="submit" className={`${btn.primary} self-start`} disabled={!!busy || code.length !== 6}>
            {busy === 'verify' ? 'Checking…' : 'Verify my takeaway'}
          </button>
        </form>
      )}
    </Card>
  );
}
