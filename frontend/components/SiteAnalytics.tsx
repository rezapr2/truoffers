'use client';

import Script from 'next/script';
import { usePathname } from 'next/navigation';

/**
 * Pages the script must not report, matched on the path. It stays loaded while people move around the site and
 * reports each page change itself, so leaving the tag out of /admin isn't enough: someone can get there from a
 * public page. The rest are opened from emailed or texted links with a secret in the query string or the path
 * (sign-in, password reset, invite, support and unsubscribe links), and the script sends both. Add new ones here.
 */
const SKIP = [
  '/admin',
  '/admin/**',
  '/login/verify',
  '/reset-password',
  '/verify-email',
  '/team-invite',
  '/support/**',
  '/unsubscribe',
  '/u/**',
];

/**
 * Visitor analytics (Rybbit, on foodbell.site) on every page except admin. It stores nothing on the device. Only in
 * production builds, so `next dev` isn't counted. The takeaways' Insights use our own events (lib/analytics.ts).
 */
export default function SiteAnalytics() {
  const pathname = usePathname();
  if (process.env.NODE_ENV !== 'production') return null;
  if (pathname === '/admin' || pathname.startsWith('/admin/')) return null;

  return (
    <Script
      src="https://foodbell.site/api/script.js"
      data-site-id="ef472bfcc4e9"
      data-skip-patterns={JSON.stringify(SKIP)}
      strategy="afterInteractive"
    />
  );
}
