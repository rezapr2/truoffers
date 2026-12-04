import type { Metadata } from 'next';
import AdminFrame from './_components/AdminFrame';

// Private workspace: never indexed. The frame (sidebar, sign-in gate) is a client component.
export const metadata: Metadata = {
  title: { default: 'Admin', template: '%s | Admin | TruOffers' },
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <AdminFrame>{children}</AdminFrame>;
}
