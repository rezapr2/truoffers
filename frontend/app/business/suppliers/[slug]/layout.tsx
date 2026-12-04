import type { Metadata } from 'next';
import { serverApi } from '@/lib/server-api';
import type { Supplier } from '@/lib/types';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const supplier = await serverApi<Supplier>(`/suppliers/${encodeURIComponent(slug)}`);
  if (!supplier) return { title: { absolute: 'Supplier not found | TruOffers for Business' }, robots: { index: false } };
  const description = (supplier.description || `${supplier.name} supplies independent takeaways. Send an enquiry through TruOffers.`)
    .replace(/\s+/g, ' ')
    .slice(0, 160);
  return {
    title: { absolute: `${supplier.name} – Takeaway supplier | TruOffers for Business` },
    description,
    alternates: { canonical: `/business/suppliers/${supplier.slug}` },
  };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
