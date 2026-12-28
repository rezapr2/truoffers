'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Alert, Spinner } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

type Channel = 'email' | 'sms' | 'alerts_sms' | 'deals';

const DONE: Record<Channel, string> = {
  email: 'We won’t send you offers and news by email any more. Emails about your account, such as password resets, still arrive.',
  sms: 'We won’t text you offers and news any more. Texts about takeaways you follow, if you turned them on, have their own unsubscribe link.',
  alerts_sms: 'We won’t text you when a takeaway you follow posts an offer. Emails and notifications you turned on still arrive.',
  deals: 'We won’t send you deals from takeaways near you any more. News from takeaways you follow still arrives.',
};

/** Unsubscribes with the values from a link in an email (u, s, c) or a text (t), and says what was turned off. */
export default function UnsubscribeResult({ link }: { link: { u?: string; s?: string; c?: string; t?: string } }) {
  const [state, setState] = useState<{ done?: Channel; error?: string }>({});
  const body = JSON.stringify(link);

  useEffect(() => {
    void api<{ channel: Channel }>('/users/unsubscribe', { method: 'POST', body })
      .then((r) => setState({ done: r.channel }))
      .catch((err) => setState({ error: errorMessage(err) }));
  }, [body]);

  return (
    <div className="mx-auto max-w-xl px-5 md:px-10 py-16">
      <h1 className="font-display text-3xl font-extrabold tracking-tight mb-6">Unsubscribe</h1>
      {!state.done && !state.error && <Spinner label="Updating your preferences…" />}
      {state.done && (
        <Alert tone="success" title="You’re unsubscribed">
          {DONE[state.done]}
        </Alert>
      )}
      {state.error && <Alert tone="danger">{state.error}</Alert>}
      <p className="text-sm text-muted mt-6">
        Changed your mind? Turn it back on from{' '}
        {state.done === 'alerts_sms' ? (
          <>
            the page of any <Link href="/following" className="text-primary font-bold">takeaway you follow</Link>
          </>
        ) : (
          <Link href="/account" className="text-primary font-bold">your account</Link>
        )}
        .
      </p>
    </div>
  );
}
