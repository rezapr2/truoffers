import type { Metadata } from 'next';
import Link from 'next/link';
import { cache } from 'react';
import { serverApi } from '@/lib/server-api';
import { townHref, townSlug } from '@/lib/town-url';
import type { Business } from '@/lib/types';
import BusinessCard from '@/components/BusinessCard';
import HelpBody from '@/components/HelpBody';

// A city set up in Categories & cities has its own name, icon and SEO text; any other town still gets a page.
interface Area {
  name?: string;
  icon?: string;
  seoText?: string;
}

// generateMetadata and the page share these requests
const loadTown = cache(async (param: string) => {
  const slug = townSlug(decodeURIComponent(param));
  const [area, data] = await Promise.all([
    serverApi<Area>(`/taxonomy/areas/${encodeURIComponent(slug)}`),
    // The API matches town names in any case, with hyphens for spaces
    serverApi<{ items: Business[]; total: number }>(`/businesses?town=${encodeURIComponent(slug)}&limit=48`),
  ]);
  // Named as its takeaways spell it ("Stoke-on-Trent"), else made from the address
  const title = area?.name || data?.items[0]?.town?.trim() || slug.replace(/(^|-)(\p{L})/gu, (_, gap: string, letter: string) => `${gap && ' '}${letter.toUpperCase()}`);
  return { area, data, title };
});

export async function generateMetadata({ params }: { params: Promise<{ town: string }> }): Promise<Metadata> {
  const { town } = await params;
  const { area, data, title } = await loadTown(town);
  return {
    title: `Takeaways in ${title} – Live Offers & Deals`,
    description: `Find the best takeaway offers in ${title}. Verified businesses, real reviews and direct ordering.`,
    // One address per town, however it was linked ("West%20Bromwich", "west-bromwich")
    alternates: { canonical: townHref(decodeURIComponent(town)) },
    // Any word makes a town page: the empty ones are kept out of search results until a takeaway is listed there
    ...(data && data.total === 0 && !area?.name ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function TownPage({ params }: { params: Promise<{ town: string }> }) {
  const { town } = await params;
  const { area, data, title } = await loadTown(town);

  return (
    <div className="mx-auto max-w-7xl px-5 md:px-10 py-8">
      <nav className="text-sm font-bold text-muted mb-4">
        <Link href="/takeaways" className="hover:text-primary">
          Takeaways
        </Link>{' '}
        / {title}
      </nav>
      <h1 className="font-display text-3xl md:text-4xl font-extrabold tracking-tight mb-2">
        {area?.icon ? `${area.icon} ` : ''}Takeaways in {title}
      </h1>
      <p className="text-muted font-semibold mb-8">
        {data?.total ?? 0} takeaway{(data?.total ?? 0) === 1 ? '' : 's'} with live offers, menus and reviews in {title}.
      </p>
      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {(data?.items || []).map((b) => (
          <BusinessCard key={b._id} business={b} />
        ))}
      </div>
      {(!data || data.items.length === 0) && (
        <div className="bg-card border border-line rounded-2xl p-10 text-center text-muted font-semibold">
          No takeaways listed in {title} yet.{' '}
          <Link href="/business" className="text-primary font-bold">
            Add your business →
          </Link>
        </div>
      )}
      {area?.seoText && (
        <section className="mt-14 bg-surface rounded-3xl px-6 py-8 md:px-10">
          <HelpBody body={area.seoText} />
        </section>
      )}
    </div>
  );
}
