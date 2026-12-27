import type { Metadata } from 'next';

const title = 'Live Takeaway Deals by Postcode';
const description =
  'Every live takeaway offer near you in one search: discounts, free items and meal deals from independent takeaways. Order direct.';

export const metadata: Metadata = {
  title,
  description,
  // Replaces the root layout's share text whole, so the site-wide fields are repeated here
  openGraph: { type: 'website', siteName: 'TruOffers', title: `${title} | TruOffers`, description, locale: 'en_GB' },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
