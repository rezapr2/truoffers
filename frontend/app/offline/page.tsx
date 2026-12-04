import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'You’re offline', robots: { index: false, follow: false } };

// Kept by the service worker (public/sw.js) and shown when a page can't load without a connection.
// Static on purpose: no data, so it renders from the cache.
export default function OfflinePage() {
  return (
    <div className="mx-auto max-w-md px-5 py-24 text-center">
      <div className="mx-auto mb-6 w-16 h-16 rounded-2xl bg-sun-soft text-brand-deep flex items-center justify-center">
        <svg viewBox="0 0 24 24" className="w-8 h-8" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" aria-hidden="true">
          <path d="M2 8.8a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0" />
          <circle cx="12" cy="19.5" r="1" fill="currentColor" />
          <path d="m3 3 18 18" />
        </svg>
      </div>
      <h1 className="font-display text-3xl font-extrabold mb-3">You’re offline</h1>
      <p className="text-muted font-semibold mb-8">
        Offers change by the minute, so we need a connection to show them. Check your signal and try again.
      </p>
      {/* A plain link on purpose: a full reload, so the service worker fetches the page again */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className="btn-soft inline-flex font-bold px-6 py-3 rounded-full">
        Try again
      </a>
    </div>
  );
}
