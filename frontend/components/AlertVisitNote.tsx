'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { startAlertVisit } from '@/lib/alert-visit';
import { track } from '@/lib/analytics';
import { errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { turnOffDeals } from '@/lib/deal-alerts';
import { Alert, btn } from './ui';

/** On a deal opened from a paid alert: that it was promoted, why they got it, and a way to stop them. */
export default function AlertVisitNote({ offerId, businessId, takeaway }: { offerId: string; businessId?: string; takeaway?: string }) {
  const { user, loading, refresh } = useAuth();
  const [from, setFrom] = useState(false);
  const [state, setState] = useState<'on' | 'busy' | 'off'>('on');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!businessId) return;
    const alertId = startAlertVisit(businessId);
    if (!alertId) return;
    track('alert_open', { offerId, businessId, metadata: { alertId } });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- only the browser's address says so, and it is read once
    setFrom(true);
  }, [offerId, businessId]);

  if (!from) return null;
  if (state === 'off') {
    return (
      <Alert tone="success" className="mb-6">
        You won’t get alerts about deals near you any more. Takeaways you follow still reach you.
      </Alert>
    );
  }
  const turnOff = async () => {
    setState('busy');
    setError(null);
    try {
      await turnOffDeals();
      setState('off');
      await refresh();
    } catch (err) {
      setState('on');
      setError(errorMessage(err));
    }
  };
  return (
    <Alert
      tone="info"
      className="mb-6"
      title="Promoted"
      action={
        loading || (user && !user.localDeals) ? undefined : user ? (
          <button type="button" className={btn.small} disabled={state === 'busy'} onClick={() => void turnOff()}>
            Turn off these alerts
          </button>
        ) : (
          <Link href="/login?next=%2Faccount" className={btn.small}>
            Sign in to turn them off
          </Link>
        )
      }
    >
      {error ?? `${takeaway ?? 'This takeaway'} paid to send you this deal. You got it because you said yes to alerts about deals near you.`}
    </Alert>
  );
}
