'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { api, ApiError } from '@/lib/api';
import { track } from '@/lib/analytics';
import { formatPostcode, offersHrefFor, placeName, useSavedLocation } from '@/lib/location';
import { discountScore, offerBusiness, openStatus } from '@/lib/offer-display';
import LocationSelector from '@/components/LocationSelector';
import SearchBox from '@/components/SearchBox';
import type { Category, SearchResult, Offer } from '@/lib/types';
import OfferCard, { OfferCardSkeleton } from '@/components/OfferCard';
import FlashDealCard from '@/components/FlashDealCard';
import BusinessCard from '@/components/BusinessCard';
import PageHero from '@/components/PageHero';
import CuisineArt from '@/components/CuisineArt';
import { btn, Modal, Toggle } from '@/components/ui';
import { ShareIcon } from '@/components/icons';

type Sort = '' | 'nearest' | 'discount' | 'newest' | 'ending';
const SORTS: { value: Sort; label: string; needsLocation?: boolean }[] = [
  { value: '', label: 'Recommended' },
  { value: 'nearest', label: 'Nearest', needsLocation: true },
  { value: 'discount', label: 'Biggest discount' },
  { value: 'newest', label: 'Newest' },
  { value: 'ending', label: 'Ending soon' },
];

// What the Filters sheet holds (cuisines stay in the chip row)
const FILTERS = [
  { key: 'delivery', label: 'Delivery', hint: 'They deliver to you' },
  { key: 'collection', label: 'Collection', hint: 'You pick it up' },
  { key: 'verifiedOnly', label: 'Verified only', hint: 'Takeaways with the TruOffers verified badge' },
  { key: 'openNow', label: 'Open now', hint: 'Open at the moment, by their listed hours' },
] as const;
type FilterKey = (typeof FILTERS)[number]['key'];

// Leaflet touches `window` — client-only
const OffersMap = dynamic(() => import('@/components/OffersMap'), {
  ssr: false,
  loading: () => <div className="text-muted font-bold py-10 text-center">Loading map…</div>,
});

/**
 * Changes this page's own query (cuisine, filters, sort, location) with the browser's history API, which Next keeps
 * in sync with useSearchParams. A router.push to the same page with only a new query didn't navigate in production
 * builds, which left the cuisine chips and filters doing nothing.
 */
function setOffersQuery(query: URLSearchParams | string, replace = false) {
  const url = `/offers${query.toString() ? `?${query.toString()}` : ''}`;
  if (replace) window.history.replaceState(null, '', url);
  else window.history.pushState(null, '', url);
}

function OffersPageInner() {
  const params = useSearchParams();

  const [categories, setCategories] = useState<Category[]>([]);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [allOffers, setAllOffers] = useState<Offer[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<'list' | 'map'>('list');
  // The UK's flash deals, for the list of offers from everywhere; a search near somewhere brings its own
  const [allFlash, setAllFlash] = useState<Offer[]>([]);

  const activeCategory = params.get('category') || '';
  const delivery = params.get('delivery') === 'true';
  const collection = params.get('collection') === 'true';
  const verifiedOnly = params.get('verifiedOnly') === 'true';
  const openNow = params.get('openNow') === 'true';
  const sort = (params.get('sort') ?? '') as Sort;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draft, setDraft] = useState<Record<FilterKey, boolean>>({ delivery, collection, verifiedOnly, openNow });
  const lat = params.get('lat');
  const lng = params.get('lng');
  const searchedPostcode = params.get('postcode');
  // "See offers from everywhere": skip the saved location
  const anywhere = params.get('anywhere') === '1';
  const saved = useSavedLocation();
  const [locationError, setLocationError] = useState<string | null>(null);
  // The district for "use my location": Top of search is sold by district, so a position alone would miss it
  const positionArea = lat && !searchedPostcode && saved?.area && String(saved.lat) === lat ? saved.area : null;

  // No location in the link: use the visitor's saved one (header pill), keeping any filters
  useEffect(() => {
    if (searchedPostcode || lat || anywhere || !saved) return;
    const target = new URL(offersHrefFor(saved), window.location.origin);
    const q = new URLSearchParams(params.toString());
    target.searchParams.forEach((value, key) => q.set(key, value));
    if (q.has('postcode') || q.has('lat')) setOffersQuery(q, true);
  }, [searchedPostcode, lat, anywhere, saved, params]);

  useEffect(() => {
    void api<Category[]>('/categories').then(setCategories).catch(() => {});
    void api<Offer[]>('/promotions/placements/flash').then(setAllFlash).catch(() => {});
  }, []);

  const runSearch = useCallback(async () => {
    setError(null);
    setLocationError(null);
    // With a cuisine picked, the API puts the offers promoted for it first
    const everywhere = (limit: number) => api<Offer[]>(`/offers?limit=${limit}${activeCategory ? `&category=${encodeURIComponent(activeCategory)}` : ''}`).catch(() => []);
    // No location at all → show latest offers nationwide
    if (!searchedPostcode && !lat) {
      setLoading(true);
      const offers = await everywhere(60);
      setAllOffers(offers);
      setResult(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const q = new URLSearchParams();
      if (searchedPostcode) q.set('postcode', searchedPostcode);
      if (lat && lng) {
        q.set('lat', lat);
        q.set('lng', lng);
        if (positionArea) q.set('postcode', positionArea);
      }
      if (activeCategory) q.set('category', activeCategory);
      if (delivery) q.set('delivery', 'true');
      if (collection) q.set('collection', 'true');
      if (verifiedOnly) q.set('verifiedOnly', 'true');
      if (sort) q.set('sort', sort);
      const res = await api<SearchResult>(`/search/offers?${q.toString()}`);
      setResult(res);
      setAllOffers(null);
    } catch (e) {
      // An unknown postcode (e.g. an old or mistyped link): say so by the search box and show offers from
      // everywhere, rather than an empty results page
      if (searchedPostcode && e instanceof ApiError && e.status === 400) {
        setLocationError(`We couldn’t find ${searchedPostcode.toUpperCase()}. Check the postcode and try again; meanwhile here are offers from everywhere.`);
        setResult(null);
        setAllOffers(await everywhere(40));
      } else {
        setError(e instanceof Error ? e.message : 'Search failed');
      }
    } finally {
      setLoading(false);
    }
  }, [searchedPostcode, lat, lng, positionArea, activeCategory, delivery, collection, verifiedOnly, sort]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- re-runs the search when URL params change; runSearch resets error/loading before awaiting
    void runSearch();
  }, [runSearch]);

  function updateParam(key: string, value: string | null) {
    const q = new URLSearchParams(params.toString());
    if (value) q.set(key, value);
    else q.delete(key);
    track('filter_apply', { metadata: { [key]: value } });
    setOffersQuery(q);
  }

  // Location searches are filtered and sorted by the API; the nationwide list here. "Open now" is by listed hours.
  const { offers, flash } = useMemo(() => {
    let list = result ? result.offers : allOffers || [];
    let flash = result ? result.flashDeals : allFlash;
    if (!result) {
      const matches = (o: Offer) => {
        const b = offerBusiness(o);
        if (activeCategory && !(b.categories ?? []).some((c) => typeof c === 'object' && c.slug === activeCategory)) return false;
        if (delivery && !o.delivery) return false;
        if (collection && !o.collection) return false;
        if (verifiedOnly && (b.verificationLevel ?? 0) < 2) return false;
        return true;
      };
      list = list.filter(matches);
      flash = flash.filter(matches);
      const by: Partial<Record<Sort, (a: Offer, b: Offer) => number>> = {
        discount: (a, b) => discountScore(b) - discountScore(a),
        newest: (a, b) => (b.publishedAt ?? b.createdAt ?? '').localeCompare(a.publishedAt ?? a.createdAt ?? ''),
        ending: (a, b) => (a.endsAt ? Date.parse(a.endsAt) : Infinity) - (b.endsAt ? Date.parse(b.endsAt) : Infinity),
      };
      // Promoted offers stay first whatever the sort, as in a search
      if (by[sort]) list = [...list.filter((o) => o.promoted), ...list.filter((o) => !o.promoted).sort(by[sort])];
    }
    if (openNow) {
      const open = (o: Offer) => openStatus(offerBusiness(o).openingHours)?.open;
      list = list.filter(open);
      flash = flash.filter(open);
    }
    return { offers: list, flash };
  }, [result, allOffers, allFlash, activeCategory, delivery, collection, verifiedOnly, openNow, sort]);

  const activeFilters = FILTERS.filter((f) => params.get(f.key) === 'true').length;
  const hasLocation = !!(searchedPostcode || lat) && !locationError;

  // The place these offers are for, shown above them with a way to change it. Null asks for one in the green hero:
  // we don't know where the visitor is, or the postcode in the link doesn't exist.
  const place = (() => {
    if (locationError) return null;
    if (searchedPostcode) return saved?.postcode === searchedPostcode ? placeName(saved) : formatPostcode(searchedPostcode);
    if (lat) return saved && String(saved.lat) === lat ? placeName(saved) : 'Your location';
    if (!saved) return null;
    return anywhere ? 'All of the UK' : placeName(saved);
  })();

  function applyFilters(next: Record<FilterKey, boolean>) {
    const q = new URLSearchParams(params.toString());
    for (const f of FILTERS) {
      if (next[f.key]) q.set(f.key, 'true');
      else q.delete(f.key);
    }
    track('filter_apply', { metadata: next });
    setFiltersOpen(false);
    setOffersQuery(q);
  }

  /** This page's query with the location in `href` (an offers link) instead of the current one, keeping the filters. */
  function queryFor(href: string) {
    const q = new URLSearchParams(params.toString());
    ['postcode', 'lat', 'lng', 'anywhere'].forEach((k) => q.delete(k));
    new URLSearchParams(href.split('?')[1]).forEach((value, key) => q.set(key, value));
    return q;
  }
  const everywhereHref = '/offers?anywhere=1';

  // Everything but cuisine and the filters, for "Clear filters"
  const clearedQuery = (() => {
    const q = new URLSearchParams(params.toString());
    ['category', ...FILTERS.map((f) => f.key)].forEach((k) => q.delete(k));
    return q.toString();
  })();

  return (
    <div>
      {place ? (
        // The filters and offers speak for themselves; the title is there for screen readers and search engines
        <h1 className="sr-only">
          {result?.searchedArea
            ? `Offers near ${result.searchedArea}`
            : searchedPostcode
              ? `Offers near ${searchedPostcode.toUpperCase()}`
              : lat
                ? 'Offers near you'
                : 'All live offers'}
        </h1>
      ) : (
        <PageHero title="All live offers" subtitle="Live deals from takeaways near you — tap a card to see how to redeem it.">
          <SearchBox tone="dark" defaultValue={searchedPostcode ?? ''} initialError={locationError} />
        </PageHero>
      )}

      <div className={`mx-auto max-w-7xl px-5 md:px-10 pb-8 ${place ? 'pt-4 md:pt-6' : 'pt-8'}`}>
      {place && (
        <div className="mb-4 md:mb-5">
          <LocationSelector
            place={place}
            onChoose={(href) => setOffersQuery(queryFor(href))}
            other={
              searchedPostcode || lat
                ? { label: 'See offers from everywhere', hint: 'All live offers in the UK', href: everywhereHref, everywhere: true }
                : anywhere && saved
                  ? { label: `Show offers near ${placeName(saved)}`, hint: 'Back to your saved location', href: offersHrefFor(saved) }
                  : undefined
            }
          />
        </div>
      )}
      {/* Cuisines: one row that scrolls sideways */}
      <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-5 px-5 md:mx-0 md:px-0 pb-1">
        {[{ _id: 'all', slug: '', name: 'All cuisines' } as Pick<Category, '_id' | 'slug' | 'name'>, ...categories].map((cat) => {
          const on = activeCategory === cat.slug;
          return (
            <button
              key={cat._id}
              onClick={() => updateParam('category', cat.slug && !on ? cat.slug : null)}
              aria-pressed={on}
              className={`flex-none inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-bold px-4 py-2.5 rounded-full transition-colors cursor-pointer ${
                on ? 'bg-tint-blue text-primary' : 'bg-card border border-line hover:border-primary'
              }`}
            >
              {cat.slug && <CuisineArt slug={cat.slug} name={cat.name} className="w-5 h-5 -my-1 -ml-1" />}
              {cat.name}
            </button>
          );
        })}
      </div>

      {/* Filters, sort, view */}
      <div className="flex items-center gap-2 flex-wrap mt-4 mb-7">
        <button
          type="button"
          onClick={() => {
            setDraft({ delivery, collection, verifiedOnly, openNow });
            setFiltersOpen(true);
          }}
          className={`inline-flex items-center gap-2 text-sm font-bold px-4 py-2.5 rounded-full border cursor-pointer transition-colors ${
            activeFilters ? 'border-primary bg-tint-blue text-primary' : 'border-line bg-card hover:border-primary'
          }`}
        >
          Filters
          {activeFilters > 0 && (
            <span className="min-w-5 h-5 px-1.5 rounded-full bg-primary text-white text-[11px] font-extrabold inline-flex items-center justify-center">{activeFilters}</span>
          )}
        </button>
        {activeFilters > 0 && (
          <button type="button" onClick={() => applyFilters({ delivery: false, collection: false, verifiedOnly: false, openNow: false })} className={`${btn.link} text-sm px-1`}>
            Clear all
          </button>
        )}
        <span className="ml-auto text-sm text-muted font-semibold hidden sm:inline">
          {!loading && `${offers.length} offer${offers.length === 1 ? '' : 's'}`}
        </span>
        <label className="inline-flex items-center gap-2 text-sm font-bold">
          <span className="text-muted">Sort</span>
          <select
            value={sort}
            onChange={(e) => updateParam('sort', e.target.value || null)}
            className="bg-card border border-line rounded-full pl-4 pr-8 py-2.5 font-bold cursor-pointer focus:border-primary outline-none"
          >
            {SORTS.filter((o) => !o.needsLocation || hasLocation).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        {result && result.businesses.length > 0 && (
          <div className="flex bg-card border border-line rounded-full p-1">
            {(['list', 'map'] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={`text-sm font-bold px-4 py-1.5 rounded-full cursor-pointer transition-colors ${view === v ? 'bg-tint-blue text-primary' : 'text-muted'}`}
              >
                {v === 'list' ? 'List' : 'Map'}
              </button>
            ))}
          </div>
        )}
      </div>

      <Modal
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filters"
        footer={
          <>
            <button type="button" className={btn.secondary} onClick={() => applyFilters({ delivery: false, collection: false, verifiedOnly: false, openNow: false })}>
              Clear all
            </button>
            <button type="button" className={btn.primary} onClick={() => applyFilters(draft)}>
              Show offers
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-5">
          {FILTERS.map((f) => (
            <Toggle key={f.key} checked={draft[f.key]} onChange={(v) => setDraft((d) => ({ ...d, [f.key]: v }))} label={f.label} hint={f.hint} />
          ))}
        </div>
      </Modal>

      {error && (
        <div className="bg-danger/10 border border-danger/25 text-danger-dark font-bold rounded-2xl px-6 py-4 mb-6">
          {error}
        </div>
      )}

      {/* Map view */}
      {!loading && view === 'map' && result && (
        <div className="mb-8">
          <OffersMap businesses={result.businesses} />
        </div>
      )}

      {/* Flash deals: the promoted ones, then offers in their last 24 hours. One row that scrolls sideways on phones, so
          the results stay near the top */}
      {!loading && view === 'list' && flash.length > 0 && (
        <section id="flash-deals" className="mb-10 scroll-mt-24" aria-labelledby="flash-deals-title">
          <h2 id="flash-deals-title" className="font-display text-xl font-extrabold tracking-tight">
            Flash deals
          </h2>
          <p className="text-sm text-muted mb-4">Catch them before they end.</p>
          <div className="flex gap-3 overflow-x-auto no-scrollbar snap-x snap-mandatory scroll-px-5 -mx-5 px-5 pb-2 sm:grid sm:grid-cols-2 lg:grid-cols-3 sm:gap-4 sm:mx-0 sm:px-0 sm:pb-0 sm:overflow-visible">
            {flash.map((offer) => (
              <div key={offer._id} className={`flex-none snap-start sm:w-auto ${flash.length > 1 ? 'w-[86%]' : 'w-full'}`}>
                <FlashDealCard offer={offer} />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Offer cards, with card-shaped placeholders while they load */}
      {view === 'list' &&
        (loading ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4" aria-busy="true" aria-label="Loading offers">
            {Array.from({ length: 6 }, (_, i) => (
              <OfferCardSkeleton key={i} />
            ))}
          </div>
        ) : offers.length > 0 ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {offers.map((offer) => (
              <OfferCard key={offer._id} offer={offer} outlineFeatured />
            ))}
          </div>
        ) : (
          !error && (
            <EmptyOffers
              area={hasLocation ? (result?.searchedArea ?? 'you') : null}
              filtered={activeFilters > 0 || !!activeCategory}
              onClearFilters={() => setOffersQuery(clearedQuery)}
              widerHref={`/offers?${queryFor(everywhereHref)}`}
              nearbyCount={result?.businesses.length ?? 0}
            />
          )
        ))}

      {/* Nearby businesses */}
      {result && result.businesses.length > 0 && (
        <section id="nearby" className="mt-12 scroll-mt-24">
          <h2 className="font-display text-2xl font-extrabold tracking-tight mb-5">
            Takeaways in this area
          </h2>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {result.businesses.map((b) => (
              <BusinessCard key={b._id} business={b} />
            ))}
          </div>
        </section>
      )}
      </div>
    </div>
  );
}

/** No offers: say where, offer a wider search, the takeaways nearby to follow, and a way to bring a local one on. */
function EmptyOffers({
  area,
  filtered,
  onClearFilters,
  widerHref,
  nearbyCount,
}: {
  area: string | null;
  filtered: boolean;
  onClearFilters: () => void;
  widerHref: string;
  nearbyCount: number;
}) {
  const [shared, setShared] = useState(false);
  async function share() {
    const url = `${window.location.origin}/business`;
    const text = 'Our local takeaways are posting their deals on TruOffers. Free to list, and orders come straight to you:';
    track('share_offer', { metadata: { network: 'invite_takeaway' } });
    if (typeof navigator.share === 'function') {
      await navigator.share({ title: 'TruOffers for takeaways', text, url }).catch(() => {});
      return;
    }
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      setShared(true);
    } catch {
      window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`, '_blank', 'noopener');
    }
  }
  return (
    <div className="bg-surface rounded-3xl px-6 py-10 md:py-12 text-center">
      <h2 className="font-display text-xl md:text-2xl font-extrabold">
        {filtered ? 'No offers match these filters' : area ? `No offers near ${area} yet` : 'No live offers right now'}
      </h2>
      <p className="text-sm text-muted mt-1.5 max-w-md mx-auto">
        {filtered ? 'Try fewer filters, or a wider area.' : 'Try a wider area. New offers are added every day.'}
      </p>
      <div className="flex gap-3 justify-center flex-wrap mt-5">
        {filtered && (
          <button type="button" onClick={onClearFilters} className={btn.primary}>
            Clear filters
          </button>
        )}
        {area && (
          <Link href={widerHref} className={filtered ? btn.secondary : btn.primary}>
            Try a wider area
          </Link>
        )}
      </div>
      <div className="mt-8 pt-6 border-t border-line max-w-lg mx-auto flex flex-col gap-3 text-sm">
        <p className="text-ink-soft">
          {nearbyCount > 0 ? (
            <>
              <a href="#nearby" className="font-bold text-primary">
                Follow takeaways nearby
              </a>{' '}
              and we’ll tell you the moment they post a deal.
            </>
          ) : (
            <>
              <Link href="/takeaways" className="font-bold text-primary">
                Follow takeaways
              </Link>{' '}
              and we’ll tell you the moment they post a deal.
            </>
          )}
        </p>
        <button type="button" onClick={share} className="inline-flex items-center justify-center gap-2 font-bold text-primary cursor-pointer">
          <ShareIcon className="w-4 h-4" />
          {shared ? 'Link copied. Send it to your local takeaway!' : 'Tell your local takeaway about TruOffers'}
        </button>
      </div>
    </div>
  );
}

export default function OffersPage() {
  return (
    <Suspense>
      <OffersPageInner />
    </Suspense>
  );
}
