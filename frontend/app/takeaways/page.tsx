import Link from 'next/link';
import { serverApi } from '@/lib/server-api';
import { serverLocation } from '@/lib/server-location';
import type { Business, Category } from '@/lib/types';
import BusinessCard from '@/components/BusinessCard';
import PageHero from '@/components/PageHero';
import CityLinks from './CityLinks';
import DirectoryFilters from './DirectoryFilters';
import PageLinks from './PageLinks';
import { directoryHref, searchedPostcode, type DirectoryQuery } from './directory-query';

export const metadata = {
  title: 'Takeaway directory: independent takeaways near you',
  description: 'Browse verified takeaways across the UK with live offers, menus and reviews.',
};

const SORTS = ['nearest', 'rating', 'offers'];

export default async function TakeawaysPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string; all?: string; category?: string; verified?: string; offers?: string; sort?: string }>;
}) {
  const params = await searchParams;
  const location = await serverLocation();
  // A postcode in the search box: the takeaways shown there, whatever location is saved
  const typed = params.q?.trim() ?? '';
  const typedPostcode = searchedPostcode(typed);
  const query: DirectoryQuery = {
    q: typed,
    category: params.category ?? '',
    verified: params.verified === '1',
    offers: params.offers === '1',
    // "Nearest" needs somewhere to measure from
    sort: SORTS.includes(params.sort ?? '') && (params.sort !== 'nearest' || location || typedPostcode) ? params.sort! : '',
    all: params.all === '1',
  };
  const page = Math.max(1, parseInt(params.page ?? '1', 10) || 1);

  // Near the postcode they searched for, else their saved location (header pill), unless they searched by name or
  // asked for all of them. How near is up to each takeaway's search radius (4 miles unless an admin set another). The
  // location still gives every card its distance, and "Nearest" its order, everywhere.
  const near = typedPostcode ?? (!query.q && !query.all ? location?.near : undefined);
  const api = new URLSearchParams();
  if (query.q && !typedPostcode) api.set('q', query.q);
  if (near) api.set('near', near);
  else if (location) api.set('from', location.near);
  if (query.category) api.set('category', query.category);
  if (query.verified) api.set('verified', 'true');
  if (query.offers) api.set('hasOffers', 'true');
  if (query.sort) api.set('sort', query.sort);
  api.set('page', String(page));
  api.set('limit', '24');

  const [data, cities, categories] = await Promise.all([
    serverApi<{ items: Business[]; total: number; page: number; pages: number; nearArea?: string }>(`/businesses?${api.toString()}`),
    serverApi<{ name: string; slug: string; count: number }[]>('/businesses/cities'),
    serverApi<Category[]>('/categories'),
  ]);
  // The API lists every takeaway when it can't place the postcode
  const unknownPostcode = Boolean(typedPostcode && data && !data.nearArea);
  const items = unknownPostcode ? [] : (data?.items ?? []);
  const filtered = Boolean((query.q && !typedPostcode) || query.category || query.verified || query.offers);
  const place = typedPostcode ?? location?.label;

  return (
    <div>
      <PageHero
        title={data?.nearArea && place ? `Takeaways near ${place}` : 'Takeaway directory'}
        subtitle="Verified profiles, live offers and ordering direct."
      >
        {data?.nearArea ? (
          <Link href={directoryHref({ ...query, q: '', all: true })} className="inline-block mb-5 text-sm font-bold text-leaf hover:text-sun">
            Show takeaways everywhere
          </Link>
        ) : (
          location &&
          !query.q && (
            <Link href={directoryHref({ ...query, all: false })} className="inline-block mb-5 text-sm font-bold text-leaf hover:text-sun">
              Show takeaways near {location.label}
            </Link>
          )
        )}
        <CityLinks cities={cities ?? []} />
      </PageHero>

      <div className="mx-auto max-w-7xl px-5 md:px-10 py-8">
        <DirectoryFilters
          key={query.q}
          query={query}
          cuisines={(categories ?? []).map((c) => ({ slug: c.slug, name: c.name }))}
          hasLocation={Boolean(location || typedPostcode)}
          total={unknownPostcode ? 0 : (data?.total ?? 0)}
        />

        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((b) => (
            <BusinessCard key={b._id} business={b} />
          ))}
        </div>

        {items.length === 0 && (
          <div className="bg-card border border-line rounded-2xl p-10 text-center text-muted font-semibold">
            {unknownPostcode
              ? `We couldn’t find ${typedPostcode}. Check the postcode and try again.`
              : filtered
                ? 'No takeaways match these filters.'
                : near
                  ? `No takeaways near ${place} yet.`
                  : 'No takeaways listed here yet.'}{' '}
            {unknownPostcode ? null : filtered ? (
              <Link href={directoryHref({ ...query, q: typedPostcode ? query.q : '', category: '', verified: false, offers: false })} className="text-primary font-bold">
                Clear filters
              </Link>
            ) : (
              data?.nearArea && (
                <Link href={directoryHref({ ...query, q: '', all: true })} className="text-primary font-bold">
                  Show takeaways everywhere
                </Link>
              )
            )}
          </div>
        )}

        {data && !unknownPostcode && <PageLinks page={data.page} pages={data.pages} href={(n) => directoryHref(query, n)} />}
      </div>
    </div>
  );
}
