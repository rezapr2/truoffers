'use client';

import Link from 'next/link';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { priceLabel, type SetupForm } from '@/lib/addons';
import { api, ApiError, errorMessage } from '@/lib/api';
import { track } from '@/lib/analytics';
import { useAuth } from '@/lib/auth-context';
import { useApi } from '@/lib/hooks';
import { FOODBELL_VERIFIED, saveToken, savedToken, type OnboardingView } from '@/lib/onboarding';
import type { Business } from '@/lib/types';
import AccountStep from '@/components/onboarding/AccountStep';
import BusinessStep, { type BusinessChoice } from '@/components/onboarding/BusinessStep';
import PhoneStep from '@/components/onboarding/PhoneStep';
import PlanStep from '@/components/onboarding/PlanStep';
import ProgressSteps from '@/components/onboarding/ProgressSteps';
import { Alert, btn, Spinner } from '@/components/ui';
import { CheckIcon } from '@/components/icons';

/**
 * Business sign-up in four steps: find or add your takeaway, verify the shop phone, create your account, choose a
 * plan. Progress is saved on the server under a token this browser keeps, so leaving and coming back (or signing
 * in halfway) carries on at the same step. Further evidence and the moderator's review continue in the dashboard;
 * verified Foodbell customers need neither.
 */
function OnboardingInner() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [token, setToken] = useState<string | null>(null);
  const [view, setView] = useState<OnboardingView | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [changing, setChanging] = useState(false);
  // Filling in the form for a takeaway that isn't listed
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [account, setAccount] = useState<{ email: string; devVerifyUrl?: string } | null>(null);
  const deepLinked = useRef(false);

  const choose = useCallback(
    async (choice: BusinessChoice) => {
      const viaFoodbell = 'foodbellStore' in choice;
      const body = JSON.stringify(viaFoodbell ? { store: choice.foodbellStore } : choice);
      let current = token;
      if (current) {
        try {
          setView(await api<OnboardingView>(`/onboarding/${current}/${viaFoodbell ? 'foodbell' : 'business'}`, { method: 'POST', body }));
        } catch (err) {
          if (!(err instanceof ApiError && err.code === 'onboarding_expired')) throw err;
          current = null;
        }
      }
      if (!current) {
        const started = await api<OnboardingView & { token: string }>(viaFoodbell ? '/onboarding/foodbell' : '/onboarding', { method: 'POST', body });
        saveToken(started.token);
        setToken(started.token);
        setView(started);
      }
      setChanging(false);
      setAdding(false);
      track('claim_start', { businessId: 'businessId' in choice ? choice.businessId : undefined, metadata: { via: 'onboarding', kind: viaFoodbell ? 'foodbell' : 'businessId' in choice ? 'existing' : 'new' } });
    },
    [token],
  );

  // Resume a saved sign-up
  useEffect(() => {
    void (async () => {
      const saved = savedToken();
      if (saved) {
        try {
          const v = await api<OnboardingView>(`/onboarding/${saved}`);
          setToken(saved);
          setView(v);
        } catch {
          saveToken(null);
        }
      }
      setLoaded(true);
    })();
  }, []);

  // Links into the flow: a listing's "Claim this business", the import robot's invitation, an old claim link
  useEffect(() => {
    if (!loaded || deepLinked.current) return;
    deepLinked.current = true;
    const claimId = params.get('claim');
    if (claimId) {
      router.replace('/dashboard/verification');
      return;
    }
    const businessId = params.get('business');
    const invite = params.get('invite');
    if (!businessId && !invite) return;
    // Someone part-way through signing up keeps their progress
    if (view && !['business', 'phone', 'done'].includes(view.step)) return;
    void (async () => {
      if (view?.step === 'done') {
        saveToken(null);
        setToken(null);
      }
      try {
        const id = businessId ?? (await api<{ business: Business }>(`/claim-invitations/${encodeURIComponent(invite!)}`)).business._id;
        await choose({ businessId: id });
      } catch (err) {
        setError(invite ? 'That invitation link has expired or was already used. Search for your takeaway below.' : errorMessage(err));
      }
    })();
  }, [loaded, params, router, view, choose]);

  // Finished: the next visit starts a new sign-up
  useEffect(() => {
    if (view?.step === 'done') saveToken(null);
  }, [view?.step]);

  function startAgain() {
    saveToken(null);
    setToken(null);
    setView(null);
    setChanging(false);
    setNotice(null);
  }

  if (!loaded) return <Spinner />;

  const step = changing || !view ? 'business' : view.step;
  const chosen = step === 'business' ? null : view?.business;
  const title = chosen && !chosen.isNew ? `Claim ${chosen.name}` : chosen || (step === 'business' && adding) ? 'Add your takeaway to TruOffers' : 'Claim or add your takeaway';

  return (
    <div className="mx-auto w-full max-w-3xl px-5 py-10 md:py-14">
      <h1 className="font-display text-3xl md:text-4xl font-extrabold tracking-tight wrap-anywhere">
        {title}
      </h1>
      <p className="text-muted font-semibold mt-1.5 mb-8">Free to join. Verified takeaways get the ✓ badge, live offers and customers nearby.</p>

      <ProgressSteps step={step} />

      {error && <Alert tone="warning" className="mb-5">{error}</Alert>}
      {step === 'done' && view?.verified && view.codeTo === 'foodbell' ? (
        <Alert tone="success" className="mb-5">{FOODBELL_VERIFIED}</Alert>
      ) : (
        notice && <Alert tone="success" className="mb-5">{notice}</Alert>
      )}

      <div className="bg-card border border-line rounded-3xl p-5 sm:p-7 md:p-8">
        {step === 'business' && <BusinessStep initialQuery={params.get('name') ?? ''} adding={adding} onAdding={setAdding} onChoose={choose} />}
        {step === 'phone' && token && view && <PhoneStep token={token} view={view} onView={setView} onChangeBusiness={() => setChanging(true)} />}
        {step === 'account' && token && view && (
          <AccountStep
            token={token}
            view={view}
            onView={(v) => {
              setView(v);
              if (v.verified && v.codeTo === 'foodbell') track('claim_complete', { businessId: v.business?._id, metadata: { via: 'foodbell' } });
              setNotice(v.verified && v.codeTo === 'foodbell' ? `${FOODBELL_VERIFIED} Your menu and deals are on their way from Foodbell.` : 'Your account is ready and the takeaway is linked to it.');
            }}
            onCreated={(email, devVerifyUrl) => setAccount({ email, devVerifyUrl })}
          />
        )}
        {step === 'plan' && token && view && <PlanStep token={token} view={view} onView={setView} />}
        {step === 'done' && view && <Done view={view} account={account} emailVerified={!!user?.emailVerified} />}
      </div>

      {view && step !== 'done' && step !== 'business' && (
        <p className="text-[13px] text-muted mt-5 text-center">
          Your progress is saved, so you can come back to this page later.{' '}
          {!view.claimId && (
            <button type="button" onClick={startAgain} className={`${btn.link} text-[13px]`}>
              Start again
            </button>
          )}
        </p>
      )}
      {step === 'business' && changing && (
        <button type="button" onClick={() => { setChanging(false); setAdding(false); }} className={`${btn.link} text-sm mt-5`}>
          ← Back to the phone check
        </button>
      )}
    </div>
  );
}

/** The end of sign-up: what still stands between them and the verified badge. */
function Done({ view, account, emailVerified }: { view: OnboardingView; account: { email: string; devVerifyUrl?: string } | null; emailVerified: boolean }) {
  const name = view.business?.name ?? 'Your takeaway';
  // While it is on sale to them, and there is something left to do
  const { data: offered } = useApi<SetupForm>(view.business?._id ? `/businesses/${view.business._id}/addons/setup` : null);
  const setup = offered && offered.missing.length > 0 && !offered.order ? offered.product : null;
  const paid = view.planKey && view.planKey !== 'free';
  const foodbell = view.codeTo === 'foodbell';
  const evidence = foodbell
    ? {
        done: false,
        title: 'Our team is checking one detail',
        body: 'Your code was right, but something about this listing needs a person to look at it. We’ll email you, usually within a working day.',
        extra: (
          <Link href="/dashboard/verification" className={`${btn.secondary} mt-2`}>
            See your verification
          </Link>
        ),
      }
    : {
        done: false,
        title: 'Add one more piece of evidence',
        body: 'A business document, your website or email, your Food Hygiene Rating, or a shop-front photo. Then our team checks it, usually within a working day.',
        extra: (
          <Link href="/dashboard/verification" className={`${btn.primary} mt-2`}>
            Add evidence
          </Link>
        ),
      };
  const firstOffer = {
    done: false,
    title: 'Get your first offer ready',
    body: 'Offers you write now are saved as drafts and can go live as soon as you’re verified.',
    extra: (
      <Link href="/dashboard/offers/new" className={`${btn.secondary} mt-2`}>
        Write an offer
      </Link>
    ),
  };
  const setUp = setup
    ? [
        {
          done: false,
          title: 'Or let us set it up for you',
          body: `We add your photos, menu, opening hours and description, write your first offers and post you a printed QR poster, for ${priceLabel(setup.price)}.${view.verified ? '' : ' You can order it once you’re verified.'}`,
          extra: view.verified ? (
            <Link href="/dashboard/addons/setup" className={`${btn.secondary} mt-2`}>
              Set it up for me
            </Link>
          ) : null,
        },
      ]
    : [];
  const verifiedSteps = [
    ...(foodbell
      ? [
          {
            done: false,
            title: 'See your Foodbell deals on TruOffers',
            body: 'Your menu and deals are copied from Foodbell and stay up to date. This can take a minute.',
            extra: (
              <Link href="/dashboard/foodbell" className={`${btn.primary} mt-2`}>
                See my deals
              </Link>
            ),
          },
        ]
      : [{ ...firstOffer, body: 'You’re verified, so it can go live.' }]),
    ...(paid
      ? [
          {
            done: false,
            title: 'Start your plan',
            body: 'You can start the plan you chose now.',
            extra: (
              <Link href="/dashboard/billing" className={`${btn.secondary} mt-2`}>
                Plan and billing
              </Link>
            ),
          },
        ]
      : []),
  ];
  const todo = [
    {
      done: emailVerified,
      title: 'Confirm your email',
      body: account ? `We sent a link to ${account.email}.` : 'Use the link we emailed you.',
      extra: account?.devVerifyUrl ? (
        <a href={account.devVerifyUrl} className="text-primary font-bold underline underline-offset-2">
          Development: open the link
        </a>
      ) : null,
    },
    ...(view.verified ? verifiedSteps : [evidence, firstOffer]),
    ...setUp,
  ];
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-2xl font-extrabold">{view.verified ? `${name} is verified` : `${name} is linked to your account`}</h2>
        <p className="text-sm text-muted mt-1">
          {!paid
            ? 'You’re on the Free plan. You can upgrade any time from Plan and billing.'
            : view.verified
              ? 'We’ve saved your plan choice.'
              : 'We’ve saved your plan choice. You can start it from Plan and billing as soon as your takeaway is verified.'}
        </p>
      </div>
      <ol className="flex flex-col gap-4">
        {todo.map((t, i) => (
          <li key={t.title} className="flex gap-4">
            <span
              className={`w-8 h-8 rounded-full flex items-center justify-center flex-none font-extrabold text-sm ${t.done ? 'bg-verified text-white' : 'bg-surface text-ink'}`}
            >
              {t.done ? <CheckIcon className="w-4 h-4" /> : i + 1}
            </span>
            <div className="flex-1 min-w-0">
              <div className={`font-extrabold ${t.done ? 'text-muted line-through' : ''}`}>{t.title}</div>
              {!t.done && <p className="text-sm text-ink-soft mt-0.5">{t.body}</p>}
              {!t.done && t.extra && <div className="mt-1.5">{t.extra}</div>}
            </div>
          </li>
        ))}
      </ol>
      <Link href="/dashboard" className={`${btn.link} text-sm`}>
        Go to your dashboard →
      </Link>
    </div>
  );
}

export default function ClaimPage() {
  return (
    <Suspense>
      <OnboardingInner />
    </Suspense>
  );
}
