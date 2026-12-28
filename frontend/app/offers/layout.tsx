import type { Metadata } from 'next';

const title = "Today's Takeaway Offers Near You";
const description =
  "Browse today's takeaway offers near you, from money off to free sides and 2-for-1 deals. Order direct from the takeaway.";

export const metadata: Metadata = {
  title,
  description,
  // Replaces the root layout's share text whole, so the site-wide fields are repeated here
  openGraph: { type: 'website', siteName: 'TruOffers', title: `${title} | TruOffers`, description, locale: 'en_GB' },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
