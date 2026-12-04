import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Business log in',
  description: 'Log in to manage your takeaway’s listing, offers and insights on TruOffers.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
