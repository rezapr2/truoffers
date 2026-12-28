'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { Spinner } from '@/components/ui';
import UnsubscribeResult from '@/components/UnsubscribeResult';

function Unsubscribe() {
  const params = useSearchParams();
  const channel = params.get('c');
  return <UnsubscribeResult link={{ u: params.get('u') ?? undefined, s: params.get('s') ?? undefined, c: channel === 'sms' || channel === 'deals' ? channel : 'email' }} />;
}

export default function UnsubscribePage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Unsubscribe />
    </Suspense>
  );
}
