'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { readConsent, saveConsent } from '@/lib/consent';

/**
 * The cookie banner (UK GDPR / PECR): shown until a choice is made, with "Accept" and "Reject" as equal buttons.
 * Nothing optional is stored before "Accept" (see lib/consent.ts). The choice can be changed at /cookies.
 */
export default function CookieConsent() {
  // Decided on the client after mount, so the server HTML is the same for everyone
  const [open, setOpen] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the stored choice is only readable after mount
    setOpen(readConsent() === null);
  }, []);

  if (!open) return null;

  const choose = (analytics: boolean) => {
    saveConsent(analytics);
    setOpen(false);
  };

  const button =
    'flex-1 sm:flex-none min-h-11 px-6 rounded-full text-[13.5px] font-extrabold border-[1.5px] border-brand-deep cursor-pointer transition-colors';

  return (
    <section
      aria-label="Cookie choices"
      className="fixed z-[90] inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-4 lg:left-4 lg:right-auto lg:max-w-md bg-card text-ink border border-line rounded-3xl shadow-lg p-5"
    >
      <h2 className="font-display text-[16px] font-extrabold mb-1.5">Cookies on TruOffers</h2>
      <p className="text-[13.5px] text-ink-soft leading-relaxed">
        We only use what the site needs to work, like keeping you signed in. With your OK we’d also keep an anonymous
        visit ID, to see how people use TruOffers and make it better. No advertising cookies, ever.{' '}
        <Link href="/cookies" className="font-bold text-primary underline underline-offset-2">
          Cookie details
        </Link>
      </p>
      <div className="flex gap-2.5 mt-4">
        <button type="button" onClick={() => choose(false)} className={`${button} bg-card text-brand-deep hover:bg-leaf-soft`}>
          Reject
        </button>
        <button type="button" onClick={() => choose(true)} className={`${button} bg-brand-deep text-white hover:bg-brand-deeper`}>
          Accept
        </button>
      </div>
    </section>
  );
}
