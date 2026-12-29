import type { Metadata } from 'next';
import Link from 'next/link';
import { cache } from 'react';
import { serverApi } from '@/lib/server-api';
import { townHref, townSlug, type CuisinePage } from '@/lib/town-url';
import type { Business } from '@/lib/types';
import Breadcrumbs from '@/components/Breadcrumbs';
import BusinessCard from '@/components/BusinessCard';
import HelpBody from '@/components/HelpBody';
import CuisineLinks from '../CuisineLinks';
import PageLinks from '../PageLinks';

// A city has every takeaway with its postcodes; any other town has those whose address names it. A city set up in
// Categories & cities also has its own name, icon and SEO text.
interface Area {
  name?: string;
  icon?: string;
  seoText?: string;
}

type Props = { params: Promise<{ town: string }>; searchParams: Promise<{ page?: string }> };

const pageNumber = (page?: string) => Math.max(1, parseInt(page ?? '1', 10) || 1);
const pageHref = (town: string, page: number) => `${townHref(town)}${page > 1 ? `?page=${page}` : ''}`;

// generateMetadata and the page share these requests
const loadTown = cache(async (param: string, page: number) => {
  const slug = townSlug(decodeURIComponent(param));
  const [area, data] = await Promise.all([
    serverApi<Area>(`/taxonomy/areas/${encodeURIComponent(slug)}`),
    // The API matches town names in any case, with hyphens for spaces
    serverApi<{ items: Business[]; total: number; page: number; pages: number; city?: string }>(`/businesses?town=${encodeURIComponent(slug)}&limit=48&page=${page}`),
  ]);
  // A town is named as its takeaways spell it ("Stoke-on-Trent"), else made from the address
  const title = area?.name || data?.city || data?.items[0]?.town?.trim() || slug.replace(/(^|-)(\p{L})/gu, (_, gap: string, letter: string) => `${gap && ' '}${letter.toUpperCase()}`);
  return { area, data, title };
});

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { town } = await params;
  const page = pageNumber((await searchParams).page);
  const [{ title }, withOffers] = await Promise.all([
    loadTown(town, page),
    // How many of the town's takeaways have a live offer, whichever page of them this is
    serverApi<{ total: number }>(`/businesses?town=${encodeURIComponent(townSlug(decodeURIComponent(town)))}&hasOffers=true&limit=1`),
  ]);
  return {
    title: `Takeaway Offers in ${title}`,
    description: `See the latest takeaway offers in ${title}. Compare deals on pizza, curry, kebabs and more, then order direct from the takeaway. Free to use.`,
    // One address per town, however it was linked ("West%20Bromwich", "west-bromwich")
    alternates: { canonical: pageHref(decodeURIComponent(town), page) },
    // Kept out of search results until the town has a live offer (sitemap.ts leaves it out too). Not when the API
    // didn't answer: that says nothing about the town.
    ...(withOffers?.total === 0 ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function TownPage({ params, searchParams }: Props) {
  const { town } = await params;
  const page = pageNumber((await searchParams).page);
  const [{ area, data, title }, cuisines] = await Promise.all([
    loadTown(town, page),
    // The cuisines with enough takeaways here for a page of their own
    serverApi<CuisinePage[]>(`/businesses/cuisine-pages?town=${encodeURIComponent(townSlug(decodeURIComponent(town)))}`),
  ]);

  return (
    <div className="mx-auto max-w-7xl px-5 md:px-10 py-8">
      <Breadcrumbs trail={[{ name: 'Takeaways', href: '/takeaways' }, { name: title, href: pageHref(decodeURIComponent(town), 1) }]} className="mb-4" />
      <h1 className="font-display text-3xl md:text-4xl font-extrabold tracking-tight mb-2">
        {area?.icon ? `${area.icon} ` : ''}Takeaways in {title}
      </h1>
      <p className="text-muted font-semibold mb-8">
        {data?.total ?? 0} takeaway{(data?.total ?? 0) === 1 ? '' : 's'} with live offers, menus and reviews in {title}.
      </p>
      <CuisineLinks title={`Cuisines in ${title}`} pages={cuisines ?? []} className="mb-8" />
      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {(data?.items || []).map((b) => (
          <BusinessCard key={b._id} business={b} cuisinePages={cuisines ?? []} />
        ))}
      </div>
      {data && <PageLinks page={data.page} pages={data.pages} href={(n) => pageHref(decodeURIComponent(town), n)} />}
      {(!data || data.total === 0) && (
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
