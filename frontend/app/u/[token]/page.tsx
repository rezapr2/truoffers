'use client';

import { use } from 'react';
import UnsubscribeResult from '@/components/UnsubscribeResult';

/** The short unsubscribe link at the end of texts (backend/src/platform/text-opt-out.ts). */
export default function TextUnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  return <UnsubscribeResult link={{ t: token }} />;
}
