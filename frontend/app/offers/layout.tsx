import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Live Takeaway Deals by Postcode',
  description: 'Every live takeaway offer near you in one search: discounts, free items and meal deals from independent takeaways. Order direct.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
