'use client';

import { useEffect } from 'react';
import { track } from './analytics';

// 'poster' is the QR poster of a done-for-you setup; 'qr' every other code we give out
const SOURCES = ['qr', 'poster'];

/** Counts a page opened from a QR code, once, and takes the mark out of the address so a copied or shared link doesn't count again. */
export function useQrScan(businessId: string | undefined, offerId?: string) {
  useEffect(() => {
    if (!businessId) return;
    const url = new URL(window.location.href);
    const source = url.searchParams.get('src');
    if (!source || !SOURCES.includes(source)) return;
    track('qr_scan', { businessId, offerId, metadata: { source } });
    url.searchParams.delete('src');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }, [businessId, offerId]);
}
