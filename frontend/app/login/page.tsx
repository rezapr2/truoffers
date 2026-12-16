'use client';

import Link from 'next/link';
import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { homeFor } from '@/lib/auth-context';
import CustomerSignIn from '@/components/CustomerSignIn';
import { SUPPLIERS_ENABLED } from '@/lib/features';

/** A path on this site to come back to after signing in. */
function safeNext(next: string | null): string | undefined {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : undefined;
}

/**
 * Customer sign-in, no password: Google, Apple, or a 6-digit code (and one-tap link) by email. The first sign-in
 * creates the account. Takeaways, suppliers and staff use Business login.
 */
function CustomerLoginInner() {
  const router = useRouter();
  const params = useSearchParams();
  const back = safeNext(params.get('next'));

  return (
    <div className="mx-auto w-full max-w-md px-5 py-12 md:py-16">
      <h1 className="font-display text-[28px] md:text-3xl leading-tight font-extrabold tracking-tight">
        Sign in to follow your favourite takeaways
      </h1>
      <p className="text-muted font-semibold mt-2 mb-7">New here? Just continue and we’ll set up your free account.</p>

      <div className="bg-card border border-line rounded-3xl p-6 md:p-7">
        <CustomerSignIn next={back} onSignedIn={(user) => router.push(back ?? homeFor(user))} />
      </div>

      <p className="text-[12.5px] text-muted text-center mt-5 leading-relaxed">
        By continuing you agree to our{' '}
        <Link href="/terms" className="font-bold text-ink-soft hover:text-primary">
          Terms
        </Link>{' '}
        and{' '}
        <Link href="/privacy" className="font-bold text-ink-soft hover:text-primary">
          Privacy policy
        </Link>
        .
      </p>
      <p className="text-[13px] font-semibold text-muted text-center mt-8 pt-6 border-t border-line">
        {SUPPLIERS_ENABLED ? 'Own a takeaway or supplier?' : 'Own a takeaway?'}{' '}
        <Link href="/business/login" className="text-primary font-bold">
          Business login →
        </Link>
      </p>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <CustomerLoginInner />
    </Suspense>
  );
}
