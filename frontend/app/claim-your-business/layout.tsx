import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Claim or add your takeaway',
  description: 'Claim your takeaway’s free listing on TruOffers: verify by text or call, post offers and take orders direct, with 0% commission.',
  alternates: { canonical: '/claim-your-business' },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
