import type { Metadata } from 'next';
import OffersPage from './OffersPage';

/**
 * A cuisine is a page of its own, linked from /categories; proxy.ts keeps the ones with no live offer out of search
 * results. A location, filter or order is the same offers seen another way.
 */
export async function generateMetadata({ searchParams }: { searchParams: Promise<{ category?: string | string[] }> }): Promise<Metadata> {
  const { category } = await searchParams;
  // The title and description are in layout.tsx
  return { alternates: { canonical: typeof category === 'string' && category ? `/offers?category=${encodeURIComponent(category)}` : '/offers' } };
}

export default function Page() {
  return <OffersPage />;
}
