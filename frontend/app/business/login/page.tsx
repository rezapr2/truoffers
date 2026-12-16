'use client';

import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { homeFor, useAuth, type LoginStep } from '@/lib/auth-context';
import { api, errorMessage } from '@/lib/api';
import CodeInput from '@/components/CodeInput';
import Logo from '@/components/Logo';
import SocialLogin from '@/components/SocialLogin';
import { Alert, btn, Field, inputClass } from '@/components/ui';
import { BadgeCheckIcon, ChartIcon, OffersIcon } from '@/components/icons';
import { SUPPLIERS_ENABLED } from '@/lib/features';

type Step = Exclude<LoginStep, { kind: 'session' }>;

interface Setup {
  secret: string;
  otpauthUrl: string;
  qrCode: string;
}

/** Staff sign-in, step two: the code from their authenticator app (or enrolling one the first time). */
function AuthenticatorStep({ step, onDone }: { step: Extract<Step, { kind: 'two_factor' | 'two_factor_setup' }>; onDone: (step: LoginStep) => void }) {
  const { acceptSession } = useAuth();
  const [code, setCode] = useState('');
  const [setup, setSetup] = useState<Setup | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function startSetup() {
    setBusy(true);
    setError(null);
    try {
      setSetup(await api<Setup>('/auth/2fa/setup', { method: 'POST', body: JSON.stringify({ challengeToken: step.challengeToken }) }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const path = step.kind === 'two_factor' ? '/auth/2fa/verify' : '/auth/2fa/enable';
      const res = await api(path, { method: 'POST', body: JSON.stringify({ challengeToken: step.challengeToken, code }) });
      onDone(acceptSession(res));
    } catch (err) {
      setError(errorMessage(err));
      setCode('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={verify} className="flex flex-col gap-4">
      <h2 className="font-display text-xl font-extrabold">Two-step sign-in</h2>
      {error && <Alert tone="danger">{error}</Alert>}
      {step.kind === 'two_factor_setup' && !setup ? (
        <>
          <p className="text-sm text-ink-soft leading-relaxed">
            Admin accounts need a second step. Install an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…) and set it up for TruOffers.
          </p>
          <button type="button" className={`${btn.primary} py-3`} onClick={startSetup} disabled={busy}>
            {busy ? 'Preparing…' : 'Set up my authenticator'}
          </button>
        </>
      ) : (
        <>
          {setup && (
            <div className="flex flex-col items-center gap-3 bg-surface rounded-2xl p-5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={setup.qrCode} alt="QR code for your authenticator app" className="w-48 h-48 rounded-xl bg-[#fff] p-2" />
              <p className="text-[13px] text-muted text-center">
                Scan it, or enter this key: <code className="font-bold text-ink break-all">{setup.secret}</code>
              </p>
            </div>
          )}
          <Field label="6-digit code from your app">
            <CodeInput value={code} onChange={setCode} label="6-digit code from your app" />
          </Field>
          <button type="submit" disabled={busy || code.length !== 6} className={`${btn.primary} py-3`}>
            {busy ? 'Checking…' : 'Sign in'}
          </button>
        </>
      )}
    </form>
  );
}

/** Business accounts that turned on sign-in codes by text: the code we just sent. */
function SmsStep({ step, onDone }: { step: Extract<Step, { kind: 'two_factor_sms' }>; onDone: (step: LoginStep) => void }) {
  const { acceptSession } = useAuth();
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState(step.devCode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api('/auth/2fa/sms/verify', { method: 'POST', body: JSON.stringify({ challengeToken: step.challengeToken, code }) });
      onDone(acceptSession(res));
    } catch (err) {
      setError(errorMessage(err));
      setCode('');
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setError(null);
    setNotice(null);
    try {
      const res = await api<{ devCode?: string }>('/auth/2fa/sms/resend', { method: 'POST', body: JSON.stringify({ challengeToken: step.challengeToken }) });
      setDevCode(res.devCode);
      setNotice('We sent you a new code.');
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <form onSubmit={verify} className="flex flex-col gap-4">
      <div>
        <h2 className="font-display text-xl font-extrabold">Enter the code we texted you</h2>
        <p className="text-sm text-muted mt-1">
          Sent to your mobile ending <span className="font-bold text-ink">{step.phoneHint.replace(/^•+\s*/, '')}</span>. It works for 10 minutes.
        </p>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}
      {devCode && <Alert tone="info">Development only: the code is {devCode}</Alert>}
      <CodeInput value={code} onChange={setCode} label="6-digit code from the text message" />
      <button type="submit" disabled={busy || code.length !== 6} className={`${btn.primary} py-3`}>
        {busy ? 'Checking…' : 'Sign in'}
      </button>
      <button type="button" onClick={resend} className={`${btn.link} text-sm self-center`}>
        Send a new code
      </button>
    </form>
  );
}

const PERKS = [
  { Icon: OffersIcon, text: 'Post offers to customers nearby, free' },
  { Icon: BadgeCheckIcon, text: 'Show the TruOffers verified badge' },
  { Icon: ChartIcon, text: 'See who views, saves and orders' },
];

function BusinessLoginInner() {
  const { login } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<Step | null>(null);

  function next(result: LoginStep) {
    if (result.kind !== 'session') {
      setStep(result);
      return;
    }
    const target = params.get('next');
    router.push(target && target.startsWith('/') && !target.startsWith('//') ? target : homeFor(result.user));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      next(await login(email, password));
    } catch (err) {
      setError(errorMessage(err, 'Login failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-surface lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* Brand panel: a short band on phones, the left half on large screens */}
      <aside className="bg-brand-deep hero-pattern text-white px-6 py-7 lg:px-14 lg:py-12 flex flex-col">
        <div className="flex items-center gap-2.5">
          <Link href="/" aria-label="TruOffers home">
            <Logo tone="light" />
          </Link>
          <span className="text-[11px] font-extrabold uppercase tracking-wider bg-sun text-[#43310A] rounded-full px-2.5 py-1">Business</span>
        </div>
        <div className="hidden lg:block my-auto max-w-md">
          <h2 className="font-display text-[40px] leading-[1.08] font-extrabold tracking-tight">Your takeaway, in front of hungry locals.</h2>
          <ul className="mt-8 flex flex-col gap-4">
            {PERKS.map(({ Icon, text }) => (
              <li key={text} className="flex items-center gap-3.5 text-[15px] font-bold text-leaf-soft">
                <span className="w-10 h-10 rounded-2xl bg-white/10 text-sun flex items-center justify-center flex-none">
                  <Icon className="w-5 h-5" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="hidden lg:block text-[13px] text-leaf-soft/70">{SUPPLIERS_ENABLED ? 'For takeaways and suppliers.' : 'For takeaways.'} 0% commission on every order.</p>
      </aside>

      <main className="px-5 py-10 lg:py-12 flex flex-col items-center justify-center">
        <div className="w-full max-w-md">
          <h1 className="font-display text-3xl font-extrabold tracking-tight">TruOffers for Business</h1>
          <p className="text-muted font-semibold mt-1.5 mb-7">{SUPPLIERS_ENABLED ? 'Sign in to manage your takeaway or supplier account.' : 'Sign in to manage your takeaway.'}</p>

          <div className="bg-card border border-line rounded-3xl p-7 shadow-sm">
            {step?.kind === 'two_factor_sms' ? (
              <SmsStep step={step} onDone={next} />
            ) : step ? (
              <AuthenticatorStep step={step} onDone={next} />
            ) : (
              <form onSubmit={submit} className="flex flex-col gap-4">
                {error && <Alert tone="danger">{error}</Alert>}
                <Field label="Work email">
                  <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
                </Field>
                <Field label="Password">
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={inputClass}
                  />
                </Field>
                <Link href="/forgot-password" className="text-sm font-bold text-primary self-end -mt-2">
                  Forgot your password?
                </Link>
                <button type="submit" disabled={busy} className={`${btn.primary} py-3.5`}>
                  {busy ? 'Signing in…' : 'Sign in'}
                </button>
                {/* Accounts first set up with Google or Apple have no password */}
                <SocialLogin onSuccess={next} />
              </form>
            )}
          </div>

          <p className="text-sm font-semibold text-muted mt-6 text-center">
            New to TruOffers?{' '}
            <Link href="/business" className="text-primary font-bold">
              Add your business
            </Link>
          </p>
          <p className="text-[13px] font-semibold text-muted mt-3 text-center">
            Looking for offers?{' '}
            <Link href="/login" className="text-primary font-bold">
              Customer sign-in →
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}

export default function BusinessLoginPage() {
  return (
    <Suspense>
      <BusinessLoginInner />
    </Suspense>
  );
}
