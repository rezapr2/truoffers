import type { Metadata } from 'next';
import CookieSettings from './CookieSettings';

export const metadata: Metadata = {
  title: 'Cookies and storage',
  description: 'What TruOffers stores on your device, why, and how to change your choice.',
  alternates: { canonical: '/cookies' },
};

// Everything the site keeps in the browser. Keep this list in step with lib/consent.ts and the code that stores.
const ROWS: { name: string; kind: 'Strictly necessary' | 'Analytics (optional)' | 'Security'; what: string; kept: string }[] = [
  { name: 'truoffers_token', kind: 'Strictly necessary', what: 'Keeps you signed in.', kept: 'Until you sign out' },
  { name: 'truoffers_consent', kind: 'Strictly necessary', what: 'Remembers your answer to the cookie banner.', kept: 'Until you change it' },
  { name: 'truoffers_location', kind: 'Strictly necessary', what: 'The postcode or town you searched, so offers stay near you.', kept: 'Until you change it' },
  { name: 'Recent searches, pending follow', kind: 'Strictly necessary', what: 'Your last searches, and a follow you tapped before signing in.', kept: 'On this device only' },
  { name: 'Notification prompt', kind: 'Strictly necessary', what: 'Remembers “Not now”, so we don’t ask about notifications again for 30 days.', kept: '30 days' },
  { name: 'Business dashboard', kind: 'Strictly necessary', what: 'For takeaway owners: the business you’re managing and an unfinished sign-up.', kept: 'Until you sign out or finish' },
  { name: 'truoffers_did', kind: 'Security', what: 'A random ID that stops the same device reporting an offer many times.', kept: 'Until you clear site data' },
  { name: 'Google reCAPTCHA', kind: 'Security', what: 'Only on some forms when you’re signed out, to stop spam. Google may set its own cookies.', kept: 'Set by Google' },
  { name: 'truoffers_sid', kind: 'Analytics (optional)', what: 'An anonymous visit ID linking a search, the offers you open and the order you click. Only after “Accept”.', kept: 'Until you close the tab' },
];

export default function CookiesPage() {
  return (
    <div className="mx-auto max-w-3xl px-5 md:px-10 py-14">
      <h1 className="font-display text-4xl font-extrabold tracking-tight mb-4">Cookies and storage</h1>
      <div className="text-[15px] font-semibold text-ink-soft leading-relaxed space-y-4 mb-8">
        <p>
          TruOffers uses no advertising or third-party tracking cookies. We keep a few small items in your browser that
          the site needs to work, and, only if you accept, one anonymous analytics ID.
        </p>
        <p>
          We count anonymous events such as an offer being viewed either way, because takeaways see those totals in
          their insights. If you reject analytics, those events carry no ID and nothing is stored on your device for
          them.
        </p>
      </div>

      <CookieSettings />

      <div className="mt-10 overflow-x-auto">
        <table className="w-full text-sm text-left border-collapse">
          <caption className="sr-only">What TruOffers stores in your browser</caption>
          <thead>
            <tr className="border-b border-line text-muted-2">
              <th scope="col" className="py-3 pr-4 font-extrabold">Name</th>
              <th scope="col" className="py-3 pr-4 font-extrabold">Type</th>
              <th scope="col" className="py-3 pr-4 font-extrabold">What it’s for</th>
              <th scope="col" className="py-3 font-extrabold">How long</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((r) => (
              <tr key={r.name} className="border-b border-line align-top">
                <td className="py-3 pr-4 font-bold break-words">{r.name}</td>
                <td className="py-3 pr-4 text-ink-soft whitespace-nowrap">{r.kind}</td>
                <td className="py-3 pr-4 text-ink-soft">{r.what}</td>
                <td className="py-3 text-ink-soft">{r.kept}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
