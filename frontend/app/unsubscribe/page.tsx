'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { Spinner } from '@/components/ui';
import UnsubscribeResult from '@/components/UnsubscribeResult';

function Unsubscribe() {
  const params = useSearchParams();
  return <UnsubscribeResult link={{ u: params.get('u') ?? undefined, s: params.get('s') ?? undefined, c: params.get('c') === 'sms' ? 'sms' : 'email' }} />;
}

export default function UnsubscribePage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Unsubscribe />
    </Suspense>
  );
}
