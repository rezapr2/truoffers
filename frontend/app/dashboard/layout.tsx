import type { Metadata } from 'next';
import DashboardFrame from './_components/DashboardFrame';

// Private workspace: never indexed. The frame (sidebar, sign-in gate) is a client component.
export const metadata: Metadata = {
  title: { default: 'Business dashboard', template: '%s | Business dashboard | TruOffers' },
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <DashboardFrame>{children}</DashboardFrame>;
}
