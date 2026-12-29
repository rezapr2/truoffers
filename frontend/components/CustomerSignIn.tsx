'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAuth, type LoginStep } from '@/lib/auth-context';
import { api, errorMessage } from '@/lib/api';
import type { User } from '@/lib/types';
import CodeInput from './CodeInput';
import DealsSignUp from './DealsSignUp';
import SocialLogin from './SocialLogin';
import { Alert, btn, Field, inputClass } from './ui';

interface CodeSent {
  email: string;
  resendAfterSeconds: number;
  // Outside production only, so the flow can be tried without an inbox
  devCode?: string;
  devLoginUrl?: string;
}

/**
 * Customer sign-in, no password: Google, Apple, or a 6-digit code (and one-tap link) by email, plus the "email me
 * offers" and "deals near you" questions. The first sign-in creates the account. Used on /login and in the sign-in sheet that opens when a
 * signed-out visitor taps Follow or Save; `next` is where the emailed link brings them back to.
 */
export default function CustomerSignIn({ next, onSignedIn }: { next?: string; onSignedIn: (user: User) => void }) {
  const { acceptSession } = useAuth();
  const [email, setEmail] = useState('');
  const [marketingEmails, setMarketingEmails] = useState(false);
  const [sent, setSent] = useState<CodeSent | null>(null);
  const [code, setCode] = useState('');
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Counts down until another code can be sent
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  function done(step: LoginStep) {
    if (step.kind !== 'session') {
      setError('This is a business account. Use Business login instead.');
      return;
    }
    onSignedIn(step.user);
  }

  async function sendCode(to: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api<Omit<CodeSent, 'email'>>('/auth/login-code', { method: 'POST', body: JSON.stringify({ email: to, next, marketingEmails: marketingEmails || undefined }) });
      setSent({ email: to.trim().toLowerCase(), ...res });
      setCode('');
      setWait(res.resendAfterSeconds);
      return true;
    } catch (err) {
      setError(errorMessage(err, 'We could not send a code. Please try again.'));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (!sent) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api('/auth/login-code/verify', { method: 'POST', body: JSON.stringify({ email: sent.email, code }) });
      done(acceptSession(res));
    } catch (err) {
      setError(errorMessage(err, 'That code did not work'));
      setCode('');
    } finally {
      setBusy(false);
    }
  }

  const businessAccount = !!error?.includes('Business login');

  return (
    <div className="flex flex-col gap-4">
    {error && (
      <Alert
        tone="danger"
        action={
          businessAccount ? (
            <Link href="/business/login" className="font-extrabold underline underline-offset-2">
              Business login
            </Link>
          ) : undefined
        }
      >
        {error}
      </Alert>
    )}
    {notice && <Alert tone="success">{notice}</Alert>}

    {!sent ? (
      <>
        <SocialLogin customerOnly marketingEmails={marketingEmails} divider={false} onSuccess={done} />
        <div className="flex items-center gap-3 text-[13px] font-bold text-muted">
          <span className="flex-1 h-px bg-line" />
          or use your email
          <span className="flex-1 h-px bg-line" />
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendCode(email);
          }}
          className="flex flex-col gap-3"
        >
          <Field label="Email">
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className={inputClass}
            />
          </Field>
          <button type="submit" disabled={busy} className={`${btn.primary} py-3.5`}>
            {busy ? 'Sending…' : 'Email me a sign-in code'}
          </button>
          <p className="text-[12.5px] text-muted text-center">We’ll send a 6-digit code and a one-tap link. No password needed.</p>
        </form>
      </>
    ) : (
      <form onSubmit={verify} className="flex flex-col gap-4">
        <div>
          <h2 className="font-display text-xl font-extrabold">Check your email</h2>
          <p className="text-sm text-muted mt-1 leading-relaxed">
            We sent a code to <span className="font-bold text-ink break-all">{sent.email}</span>. Enter it below, or tap the link in the email.
          </p>
        </div>
        {sent.devCode && (
          <Alert tone="info">
            Development only: the code is <span className="font-extrabold">{sent.devCode}</span>
            {sent.devLoginUrl && (
              <>
                {' '}
                or{' '}
                <a href={sent.devLoginUrl} className="underline underline-offset-2 font-bold">
                  open the link
                </a>
              </>
            )}
          </Alert>
        )}
        <CodeInput value={code} onChange={setCode} />
        <button type="submit" disabled={busy || code.length !== 6} className={`${btn.primary} py-3.5`}>
          {busy ? 'Checking…' : 'Sign in'}
        </button>
        <div className="flex items-center justify-between gap-3 text-sm">
          <button
            type="button"
            onClick={() => {
              setSent(null);
              setError(null);
              setNotice(null);
            }}
            className={btn.link}
          >
            Use a different email
          </button>
          <button
            type="button"
            disabled={busy || wait > 0}
            onClick={async () => {
              if (await sendCode(sent.email)) setNotice('We sent you a new code.');
            }}
            className={`${btn.link} disabled:text-muted`}
          >
            {wait > 0 ? `Resend in ${wait}s` : 'Resend code'}
          </button>
        </div>
      </form>
    )}
    {/* Kept while the code is typed, so going back to change the email keeps the answers */}
    <div hidden={!!sent}>
      <div className="flex flex-col gap-4 pt-4 border-t border-line">
        <DealsSignUp />
        <label className="flex items-start gap-3 text-[13.5px] font-semibold text-ink-soft cursor-pointer">
          <input
            type="checkbox"
            checked={marketingEmails}
            onChange={(e) => setMarketingEmails(e.target.checked)}
            className="mt-0.5 w-4 h-4 flex-none accent-[var(--color-primary)]"
          />
          <span>Email me offers and news from TruOffers. You can unsubscribe at any time.</span>
        </label>
      </div>
    </div>
    </div>
  );
}
