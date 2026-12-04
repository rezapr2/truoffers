'use client';

import { useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { syncPush } from '@/lib/push';

/**
 * Registers /sw.js (installable app, offline page, push notifications). Only in production builds, so `next dev`
 * never serves stale chunks from the worker's cache; set NEXT_PUBLIC_SW_IN_DEV=1 to try it locally.
 */
export default function ServiceWorker() {
  const { user } = useAuth();

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    if (process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_SW_IN_DEV !== '1') return;
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {});
  }, []);

  useEffect(() => {
    if (user) void syncPush();
  }, [user]);

  return null;
}
