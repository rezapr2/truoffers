import Link from 'next/link';
import { serverApi } from '@/lib/server-api';
import { serverLocation } from '@/lib/server-location';
import { townHref } from '@/lib/town-url';
import type { Business, Category } from '@/lib/types';
import BusinessCard from '@/components/BusinessCard';
import PageHero from '@/components/PageHero';
import DirectoryFilters from './DirectoryFilters';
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

  const [data, towns, categories] = await Promise.all([
    serverApi<{ items: Business[]; total: number; page: number; pages: number; nearArea?: string }>(`/businesses?${api.toString()}`),
    serverApi<{ town: string; count: number }[]>('/businesses/towns'),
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
        {/* Towns: each has its own page */}
        <div className="flex gap-2.5 flex-wrap">
          {(towns || []).map((t) => (
            <Link
              key={t.town}
              href={townHref(t.town)}
              className="bg-white/12 text-white text-sm font-bold px-4 py-2.5 rounded-full hover:bg-white hover:text-brand-deep transition-colors"
            >
              {t.town} · {t.count}
            </Link>
          ))}
        </div>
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

        {data && data.pages > 1 && !unknownPostcode && (
          <nav aria-label="Pages" className="flex gap-2 justify-center flex-wrap pt-10">
            {Array.from({ length: data.pages }, (_, i) => (
              <Link
                key={i}
                href={directoryHref(query, i + 1)}
                aria-current={data.page === i + 1 ? 'page' : undefined}
                className={`w-10 h-10 flex items-center justify-center rounded-full font-bold text-sm ${
                  data.page === i + 1 ? 'bg-tint-blue text-primary' : 'bg-card border border-line'
                }`}
              >
                {i + 1}
              </Link>
            ))}
          </nav>
        )}
      </div>
    </div>
  );
}
