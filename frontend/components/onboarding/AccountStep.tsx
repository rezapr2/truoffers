'use client';

import Link from 'next/link';
import { useState } from 'react';
import { api, ApiError, errorMessage } from '@/lib/api';
import { isStaff, useAuth } from '@/lib/auth-context';
import type { OnboardingView } from '@/lib/onboarding';
import { Alert, btn, Field, inputClass } from '../ui';

const RETURN = encodeURIComponent('/claim-your-business');

/**
 * Step 3: who runs the takeaway. New people create a business account here (the phone check is already done);
 * someone signed in puts the claim on their own account.
 */
export default function AccountStep({
  token,
  view,
  onView,
  onCreated,
}: {
  token: string;
  view: OnboardingView;
  onView: (view: OnboardingView) => void;
  /** A new account: the email-confirmation link (development only) for the last step's reminder. */
  onCreated: (email: string, devVerifyUrl?: string) => void;
}) {
  const { user, acceptSession, refresh, logout } = useAuth();
  const [form, setForm] = useState({ name: view.prefill?.name ?? '', email: view.prefill?.email ?? '', password: '', marketingEmails: false });
  const checked = view.codeTo === 'foodbell' ? 'Your code is right.' : 'The shop phone is checked.';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exists, setExists] = useState(false);

  async function attach() {
    setBusy(true);
    setError(null);
    try {
      const next = await api<OnboardingView>(`/onboarding/${token}/attach`, { method: 'POST' });
      // A customer is now an owner
      await refresh();
      onView(next);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setExists(false);
    try {
      const res = await api<{ onboarding: OnboardingView; devVerifyUrl?: string }>(`/onboarding/${token}/account`, {
        method: 'POST',
        body: JSON.stringify({ ...form, marketingEmails: form.marketingEmails || undefined }),
      });
      acceptSession(res);
      onCreated(form.email, res.devVerifyUrl);
      onView(res.onboarding);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'account_exists') setExists(true);
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (user) {
    const blocked = isStaff(user) || user.role === 'supplier';
    return (
      <div className="flex flex-col gap-5">
        <div>
          <h2 className="font-display text-2xl font-extrabold">Your account</h2>
          <p className="text-sm text-muted mt-1">{checked} Now link the takeaway to your account.</p>
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="flex items-center gap-4 bg-surface rounded-2xl px-4 py-3">
          <div className="w-11 h-11 rounded-full bg-sun-soft flex items-center justify-center font-display font-extrabold text-brand-deep flex-none">{user.name.charAt(0)}</div>
          <div className="flex-1 min-w-0">
            <div className="font-extrabold truncate">{user.name}</div>
            <div className="text-[13px] text-muted truncate">{user.email}</div>
          </div>
        </div>
        {blocked ? (
          <Alert tone="warning">
            {isStaff(user) ? 'Staff accounts can’t claim a takeaway.' : 'Supplier accounts can’t claim a takeaway.'} Sign out, then create a takeaway account.
          </Alert>
        ) : (
          <button className={`${btn.primary} py-3 self-start`} disabled={busy} onClick={attach}>
            {busy ? 'Linking…' : `Continue as ${user.name.split(' ')[0]}`}
          </button>
        )}
        <button type="button" onClick={logout} className={`${btn.link} text-sm self-start`}>
          Not you? Sign out and use another account
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={create} className="flex flex-col gap-4">
      <div>
        <h2 className="font-display text-2xl font-extrabold">Create your business account</h2>
        <p className="text-sm text-muted mt-1">
          {checked} {view.prefill?.email ? 'We’ve filled in your details from Foodbell: just choose a password.' : 'This is the account you’ll use to post offers and see your insights.'}
        </p>
      </div>
      {error && (
        <Alert
          tone="danger"
          action={
            exists ? (
              <div className="flex flex-col gap-1 text-[13px]">
                <Link href={`/business/login?next=${RETURN}`} className="font-extrabold underline underline-offset-2">
                  Business login
                </Link>
                <Link href={`/login?next=${RETURN}`} className="font-bold underline underline-offset-2">
                  Customer sign-in
                </Link>
              </div>
            ) : undefined
          }
        >
          {error}
          {exists && ' You’ll come straight back here.'}
        </Alert>
      )}
      <Field label="Your name" required>
        <input required minLength={2} autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputClass} />
      </Field>
      <Field label="Work email" required hint="We’ll send a link to confirm it.">
        <input type="email" required autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputClass} />
      </Field>
      <Field label="Password" required hint="At least 8 characters.">
        <input
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          className={inputClass}
        />
      </Field>
      <label className="flex items-start gap-3 text-[13.5px] font-semibold text-ink-soft cursor-pointer">
        <input
          type="checkbox"
          checked={form.marketingEmails}
          onChange={(e) => setForm({ ...form, marketingEmails: e.target.checked })}
          className="mt-0.5 w-4 h-4 flex-none accent-[var(--color-primary)]"
        />
        <span>Email me tips and news for takeaways. You can unsubscribe at any time.</span>
      </label>
      <button type="submit" disabled={busy} className={`${btn.primary} py-3`}>
        {busy ? 'Creating…' : 'Create account and continue'}
      </button>
      <p className="text-[13px] text-muted">
        Already have an account?{' '}
        <Link href={`/business/login?next=${RETURN}`} className="font-bold text-primary">
          Sign in
        </Link>{' '}
        and you’ll come straight back here.
      </p>
    </form>
  );
}
