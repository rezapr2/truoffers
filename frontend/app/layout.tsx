import type { Metadata, Viewport } from 'next';
import { ViewTransition } from 'react';
import { Poppins } from 'next/font/google';
import './globals.css';
import { AuthProvider } from '@/lib/auth-context';
import AppShell from '@/components/AppShell';
import PendingActions from '@/components/PendingActions';
import LocationSync from '@/components/LocationSync';
import Footer from '@/components/Footer';
import { THEME_SCRIPT } from '@/lib/theme';
import ServiceWorker from '@/components/ServiceWorker';
import PushPrompt from '@/components/PushPrompt';
import CookieConsent from '@/components/CookieConsent';
import SiteAnalytics from '@/components/SiteAnalytics';

// Self-hosted and preloaded by next/font (no request to Google, no layout shift: a size-adjusted fallback is
// used until it loads). Only the weights the type scale uses: semibold→400, bold→500, extrabold→600, <strong>→700.
const poppins = Poppins({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-poppins',
  display: 'swap',
  preload: true,
});

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://truoffers.co.uk';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'Takeaway Offers & Deals Near You | TruOffers UK',
    template: '%s | TruOffers',
  },
  description:
    'Find live takeaway offers near you in one search. Enter your postcode, compare local deals and order direct from the takeaway. Free to use.',
  openGraph: {
    type: 'website',
    siteName: 'TruOffers',
    title: 'Takeaway Offers & Deals Near You | TruOffers UK',
    description:
      'Find live takeaway offers near you in one search. Enter your postcode, compare local deals and order direct from the takeaway. Free to use.',
    locale: 'en_GB',
  },
  twitter: {
    card: 'summary_large_image',
  },
  appleWebApp: { capable: true, title: 'TruOffers', statusBarStyle: 'default' },
  icons: { icon: [{ url: '/icon.svg', type: 'image/svg+xml' }, { url: '/favicon.ico' }] },
};

export const viewport: Viewport = {
  // The top bar is the same deep green in light and dark
  themeColor: '#10462F',
  // Lets the bottom tab bar sit clear of the iPhone home indicator (env(safe-area-inset-bottom))
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // data-theme is set by THEME_SCRIPT before React loads, so the server HTML can't match it
    <html lang="en-GB" className={poppins.variable} suppressHydrationWarning>
      <head>
        {/* Light or dark before the first paint (lib/theme.ts) */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen antialiased">
        <AuthProvider>
          <AppShell footer={<Footer />}>
            {/* Navigations crossfade (View Transitions API); see the ::view-transition rules in globals.css */}
            <main className="flex-1">
              <ViewTransition>{children}</ViewTransition>
            </main>
          </AppShell>
          <PendingActions />
          <LocationSync />
          <ServiceWorker />
          <PushPrompt />
          <CookieConsent />
        </AuthProvider>
        <SiteAnalytics />
      </body>
    </html>
  );
}
