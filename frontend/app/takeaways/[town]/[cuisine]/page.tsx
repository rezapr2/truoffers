import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { serverApi, serverApiResult } from '@/lib/server-api';
import { cuisinePageWording } from '@/lib/takeaway-wording';
import { cuisineHref, townHref, townSlug, type CuisinePage } from '@/lib/town-url';
import type { Business } from '@/lib/types';
import Breadcrumbs from '@/components/Breadcrumbs';
import BusinessCard from '@/components/BusinessCard';
import CuisineLinks from '../../CuisineLinks';
import PageLinks from '../../PageLinks';

type Props = { params: Promise<{ town: string; cuisine: string }>; searchParams: Promise<{ page?: string }> };

const pageNumber = (page?: string) => Math.max(1, parseInt(page ?? '1', 10) || 1);

// generateMetadata and the page share this request. `missing` is a cuisine or town without such pages; one that only has
// too few takeaways is still answered, as not `listed`.
const loadCuisine = cache((town: string, cuisine: string) =>
  serverApiResult<CuisinePage>(`/businesses/cuisine-pages/${encodeURIComponent(townSlug(decodeURIComponent(town)))}/${encodeURIComponent(decodeURIComponent(cuisine).toLowerCase())}`),
);

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { town, cuisine } = await params;
  const result = await loadCuisine(town, cuisine);
  if (result.status === 'missing') return { title: 'Page not found', robots: { index: false } };
  // The API didn't answer: nothing to say yet, and above all not "noindex"
  if (result.status === 'unavailable') return { title: 'Takeaways & offers' };
  const page = pageNumber((await searchParams).page);
  const { title, description } = cuisinePageWording(result.data.cuisine.name, result.data.town.name, result.data);
  return {
    title,
    description,
    alternates: { canonical: `${cuisineHref(result.data)}${page > 1 ? `?page=${page}` : ''}` },
    // Too few takeaways: kept out of search results until there are enough again (the API leaves it out of the sitemap
    // and the links to these pages too)
    ...(result.data.listed ? {} : { robots: { index: false, follow: true } }),
  };
}

/** One cuisine's takeaways in one town, live offers first, for searches like "pizza delivery Birmingham". */
export default async function CuisineTownPage({ params, searchParams }: Props) {
  const { town, cuisine } = await params;
  const result = await loadCuisine(town, cuisine);
  if (result.status === 'missing') notFound();
  // error.tsx offers to try again, and search engines come back later
  if (result.status === 'unavailable') throw new Error('The API did not answer');

  const here = result.data;
  const [data, pages] = await Promise.all([
    serverApi<{ items: Business[]; total: number; page: number; pages: number }>(
      `/businesses?town=${encodeURIComponent(here.town.slug)}&category=${encodeURIComponent(here.cuisine.slug)}&sort=offers&limit=48&page=${pageNumber((await searchParams).page)}`,
    ),
    serverApi<CuisinePage[]>(`/businesses/cuisine-pages?town=${encodeURIComponent(here.town.slug)}`),
  ]);
  const others = (pages ?? []).filter((p) => p.cuisine.slug !== here.cuisine.slug);
  const { name, heading, intro } = cuisinePageWording(here.cuisine.name, here.town.name, here);

  return (
    <div className="mx-auto max-w-7xl px-5 md:px-10 py-8">
      <Breadcrumbs
        trail={[
          { name: 'Takeaways', href: '/takeaways' },
          { name: here.town.name, href: townHref(here.town.slug) },
          { name, href: cuisineHref(here) },
        ]}
        className="mb-4"
      />
      <h1 className="font-display text-3xl md:text-4xl font-extrabold tracking-tight mb-2">{heading}</h1>
      <p className="text-muted font-semibold mb-8">{intro}</p>
      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {(data?.items ?? []).map((b) => (
          <BusinessCard key={b._id} business={b} cuisinePages={others} />
        ))}
      </div>
      {data && <PageLinks page={data.page} pages={data.pages} href={(n) => `${cuisineHref(here)}${n > 1 ? `?page=${n}` : ''}`} />}
      <CuisineLinks title={`Other cuisines in ${here.town.name}`} pages={others} className="mt-12" />
      <Link href={townHref(here.town.slug)} className="inline-block mt-6 py-1.5 font-bold text-primary hover:underline">
        All takeaways in {here.town.name} →
      </Link>
    </div>
  );
}
