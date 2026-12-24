'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type { OnboardingView } from '@/lib/onboarding';
import type { Plan } from '@/lib/types';
import { Alert, btn, Spinner } from '../ui';
import { CheckIcon } from '../icons';

// The three plans offered at sign-up; the rest are on the billing page
const SIGNUP_PLANS = ['free', 'standard', 'professional'];

const price = (n: number) => (n === 0 ? '£0' : `£${n.toFixed(2).replace(/\.00$/, '')}`);

/**
 * Step 4. Paid plans can only be bought once the business is verified, so a paid choice is saved and offered at
 * checkout as soon as the takeaway is verified. Nobody is charged before then.
 */
export default function PlanStep({ token, view, onView }: { token: string; view: OnboardingView; onView: (view: OnboardingView) => void }) {
  const { user } = useAuth();
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api<Plan[]>('/billing/plans?audience=takeaway')
      .then((all) => {
        const picked = all.filter((p) => SIGNUP_PLANS.includes(p.key));
        setPlans(picked.length >= 2 ? picked : all);
      })
      .catch((err) => setError(errorMessage(err)));
  }, []);

  async function choose(planKey: string) {
    setBusy(planKey);
    setError(null);
    try {
      onView(await api<OnboardingView>(`/onboarding/${token}/plan`, { method: 'POST', body: JSON.stringify({ planKey }) }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (!user) {
    return (
      <Alert tone="info" title="Sign in to finish" action={<Link href={`/business/login?next=${encodeURIComponent('/claim-your-business')}`} className={btn.primary}>Sign in</Link>}>
        Sign in with the account you created for {view.business?.name ?? 'your takeaway'} to choose a plan.
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="font-display text-2xl font-extrabold">Choose a plan</h2>
        <p className="text-sm text-muted mt-1">
          {view.verified
            ? 'Start free, or pick a paid plan now. You won’t pay anything on this page: paid plans start from Plan and billing.'
            : 'Start free, or pick a paid plan now. Paid plans begin once we’ve verified your takeaway, so you won’t pay anything before then.'}
        </p>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {!plans ? (
        <Spinner />
      ) : (
        <div className={`grid gap-4 ${plans.length >= 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
          {plans.map((plan) => {
            const highlighted = !!plan.badgeText;
            const chosen = view.planKey === plan.key;
            return (
              <div key={plan.key} className={`relative border rounded-3xl p-5 flex flex-col ${highlighted ? 'border-primary shadow-sm' : 'border-line'} ${chosen ? 'bg-tint-blue/50' : 'bg-card'}`}>
                {plan.badgeText && (
                  <span className="absolute -top-3 left-5 bg-sun text-[#43310A] text-[11px] font-extrabold uppercase tracking-wide px-2.5 py-1 rounded-full">{plan.badgeText}</span>
                )}
                <div className="font-display text-lg font-extrabold">{plan.name}</div>
                {plan.bestFor && <div className="text-[13px] text-muted">{plan.bestFor}</div>}
                <div className="mt-3 flex items-baseline gap-1">
                  <span className="font-display text-3xl font-extrabold">{price(plan.monthlyPrice)}</span>
                  <span className="text-[13px] text-muted font-bold">/month</span>
                </div>
                <ul className="mt-4 mb-5 flex flex-col gap-2 text-[13.5px] text-ink-soft">
                  {plan.features.slice(0, 5).map((f) => (
                    <li key={f} className="flex gap-2">
                      <CheckIcon className="w-4 h-4 text-verified flex-none mt-0.5" />
                      {f}
                    </li>
                  ))}
                </ul>
                <button
                  className={`${highlighted ? btn.primary : btn.secondary} mt-auto`}
                  disabled={!!busy}
                  onClick={() => choose(plan.key)}
                >
                  {busy === plan.key ? 'Saving…' : plan.monthlyPrice === 0 ? 'Start free' : `Choose ${plan.name}`}
                </button>
              </div>
            );
          })}
        </div>
      )}
      <p className="text-[12.5px] text-muted">
        Prices {plans?.[0]?.pricesIncludeVat ? 'include VAT' : `exclude VAT (${plans?.[0]?.vatRatePercent ?? 20}%)`}. Change or cancel any time from Plan and billing.
      </p>
    </div>
  );
}
