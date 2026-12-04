'use client';

import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { homeFor, useAuth } from '@/lib/auth-context';
import { api, errorMessage } from '@/lib/api';
import { Alert, btn, Spinner } from '@/components/ui';

/** Where the one-tap link in the sign-in email lands: signs the customer in and sends them on. */
function VerifyLinkInner() {
  const { acceptSession } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get('token');
  const next = params.get('next');
  const [error, setError] = useState<string | null>(null);
  // The link works once; development's double-run effects must not spend it twice
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    api('/auth/login-link/verify', { method: 'POST', body: JSON.stringify({ token }) })
      .then((res) => {
        const step = acceptSession(res);
        if (step.kind !== 'session') throw new Error('Please sign in again');
        router.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : homeFor(step.user));
      })
      .catch((err) => setError(errorMessage(err, 'This link did not work')));
  }, [token, next, acceptSession, router]);

  const problem = token ? error : 'This sign-in link is incomplete. Copy the whole link from the email, or ask for a new code.';

  return (
    <div className="mx-auto w-full max-w-md px-5 py-16">
      {problem ? (
        <div className="flex flex-col gap-4">
          <h1 className="font-display text-2xl font-extrabold">That link didn’t work</h1>
          <Alert tone="danger">{problem}</Alert>
          <Link href={`/login${next ? `?next=${encodeURIComponent(next)}` : ''}`} className={`${btn.primary} py-3`}>
            Get a new sign-in code
          </Link>
        </div>
      ) : (
        <Spinner label="Signing you in…" />
      )}
    </div>
  );
}

export default function VerifyLinkPage() {
  return (
    <Suspense>
      <VerifyLinkInner />
    </Suspense>
  );
}
