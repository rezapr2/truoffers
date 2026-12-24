import type { Metadata } from 'next';
import Link from 'next/link';
import { SITE_NAME, SITE_URL } from '@/lib/blog';
import { serverApi } from '@/lib/server-api';
import { serverLocation } from '@/lib/server-location';
import type { Offer } from '@/lib/types';
import JsonLd from '@/components/JsonLd';
import OfferCard from '@/components/OfferCard';
import { HomeSearch } from '@/components/LocationSearch';
import { ArrowRightIcon, BadgeCheckIcon, HeartIcon, PinIcon, StoreIcon, TagIcon } from '@/components/icons';

// Content → Homepage, resolved by the API. The homepage is kept to the search, so only the announcement
// strips are shown; the API's figures, featured takeaways, top picks and flash deals are not used here.
// "Featured offers" is separate: it's there only while an offer is promoted on the homepage (admin → Promotions).
interface HomeContent {
  banners: { id: string; text: string; link?: string; tone?: 'sun' | 'leaf' | 'tomato' }[];
}

const STRIP_TONES = {
  sun: 'bg-sun text-[#43310A]',
  leaf: 'bg-leaf text-brand-deeper',
  tomato: 'bg-tomato-strong text-white',
};

// How it works: one short line each, shown right under the hero search
const STEPS = [
  { Icon: PinIcon, tint: 'bg-sun-soft text-brand-deep', title: 'Enter your postcode', line: 'See every live offer near you.' },
  { Icon: HeartIcon, tint: 'bg-tomato-soft/60 text-tomato', title: 'Follow your favourites', line: 'Hear first when they post a deal.' },
  { Icon: StoreIcon, tint: 'bg-leaf-soft text-brand', title: 'Order direct', line: 'No middleman, no mark-ups.' },
];

// The trust strip that replaced the stats bar: what's always true, no counts
const TRUST = [
  { Icon: TagIcon, label: '0% commission' },
  { Icon: BadgeCheckIcon, label: 'Verified takeaways' },
  { Icon: StoreIcon, label: 'Order direct from the shop' },
];

export const metadata: Metadata = { alternates: { canonical: '/' } };

// The name search engines show above every result from this site. "True Offers" is how people say and type it.
const SITE_JSON_LD = {
  '@graph': [
    {
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      name: SITE_NAME,
      alternateName: ['True Offers', 'TruOffers.co.uk'],
      url: `${SITE_URL}/`,
      inLanguage: 'en-GB',
      publisher: { '@id': `${SITE_URL}/#organization` },
    },
    {
      '@type': 'Organization',
      '@id': `${SITE_URL}/#organization`,
      name: SITE_NAME,
      alternateName: 'True Offers',
      url: `${SITE_URL}/`,
      logo: `${SITE_URL}/icon-512.png`,
    },
  ],
};

export default async function HomePage() {
  const location = await serverLocation();
  const [home, promoted] = await Promise.all([
    serverApi<HomeContent>('/content/home'),
    serverApi<Offer[]>(`/promotions/placements/homepage${location ? `?near=${encodeURIComponent(location.near)}` : ''}`),
  ]);
  const banners = home?.banners ?? [];
  const featured = promoted ?? [];

  return (
    <div>
      <JsonLd data={SITE_JSON_LD} />
      {/* The announcement strips and the hero share exactly the first screen under the sticky header
          (h-16, lg:h-20) and, on phones, above the bottom tab bar (4rem), so nothing else shows until you scroll.
          With featured offers they stop short, so the top of the first ones shows */}
      <div
        className={`flex flex-col ${
          featured.length
            ? 'min-h-[calc(100svh-19rem-env(safe-area-inset-bottom))] lg:min-h-[calc(100svh-19rem)]'
            : 'min-h-[calc(100svh-8rem-env(safe-area-inset-bottom))] lg:min-h-[calc(100svh-5rem)]'
        }`}
      >
        {banners.length > 0 && (
          <div className="flex flex-col">
            {banners.map((b) => {
              const body = <span className="font-extrabold text-[14px]">{b.text}</span>;
              return (
                <div key={b.id} className={`${STRIP_TONES[b.tone ?? 'sun']} text-center px-5 py-2.5`}>
                  {b.link ? (
                    <Link href={b.link} className="hover:underline underline-offset-4">
                      {body} →
                    </Link>
                  ) : (
                    body
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* ---------------- Hero: one job, the search ---------------- */}
        <section className="flex-1 flex items-center bg-brand-deep hero-pattern text-white rounded-b-[2rem] md:rounded-b-[3rem]">
          <div className={`w-full mx-auto max-w-3xl px-5 md:px-10 text-center ${featured.length ? 'py-10 md:py-12' : 'py-16 md:py-20'}`}>
            <h1 className="rise font-display text-[40px] leading-[1.06] md:text-[64px] font-extrabold tracking-tight mb-4 md:mb-5">
              Delicious deals
              <br />
              at your doorstep
            </h1>
            <p
              className="rise text-[15px] md:text-lg text-leaf-soft/85 mb-8 md:mb-10 leading-relaxed text-balance"
              style={{ animationDelay: '120ms' }}
            >
              Every live takeaway offer near you, in one search.
            </p>
            <div className="rise" style={{ animationDelay: '240ms' }}>
              <HomeSearch initial={location && { label: location.label, postcode: location.near }} />
            </div>
          </div>
        </section>
      </div>

      <div className="mx-auto max-w-7xl">
        {/* ---------------- Featured offers: the ones promoted on the homepage, each labelled so ---------------- */}
        {featured.length > 0 && (
          <section id="featured-offers" className="px-5 md:px-10 pt-7 md:pt-9 scroll-mt-20" aria-labelledby="featured-offers-title">
            <div className="flex items-baseline justify-between gap-4 mb-4 md:mb-5">
              <h2 id="featured-offers-title" className="font-display text-2xl md:text-[30px] font-extrabold tracking-tight">
                Featured offers
              </h2>
              <Link href={location ? `/offers?postcode=${encodeURIComponent(location.near)}` : '/offers'} className="flex-none text-sm font-extrabold text-primary">
                See all offers
              </Link>
            </div>
            {/* One row that scrolls sideways on phones, as Flash deals does on the offers page */}
            <div className="flex gap-3 overflow-x-auto no-scrollbar snap-x snap-mandatory scroll-px-5 -mx-5 px-5 pb-2 sm:grid sm:grid-cols-2 lg:grid-cols-3 sm:gap-4 sm:mx-0 sm:px-0 sm:pb-0 sm:overflow-visible">
              {featured.map((offer) => (
                <div key={offer._id} className={`grid flex-none snap-start sm:w-auto ${featured.length > 1 ? 'w-[86%]' : 'w-full'}`}>
                  <OfferCard offer={offer} />
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ---------------- How it works, straight under the search ---------------- */}
        <section className="px-5 md:px-10 pt-12 md:pt-16" aria-labelledby="how-it-works">
          <h2
            id="how-it-works"
            className="font-display text-2xl md:text-[30px] font-extrabold tracking-tight mb-7 md:mb-10 text-center"
          >
            How it works
          </h2>
          <ol className="grid md:grid-cols-3 gap-5 md:gap-10 max-w-md md:max-w-5xl mx-auto">
            {STEPS.map(({ Icon, tint, title, line }) => (
              <li key={title} className="flex md:flex-col items-center gap-4 md:gap-0 md:text-center">
                <span
                  className={`w-14 h-14 md:w-16 md:h-16 md:mb-4 flex-none rounded-2xl flex items-center justify-center ${tint}`}
                >
                  <Icon className="w-7 h-7 md:w-8 md:h-8" />
                </span>
                <div>
                  <div className="text-[16px] font-extrabold mb-0.5 md:mb-1">{title}</div>
                  <div className="text-[14px] text-muted font-semibold">{line}</div>
                </div>
              </li>
            ))}
          </ol>

          <ul
            aria-label="Why TruOffers"
            className="mt-10 md:mt-12 max-w-md md:max-w-4xl mx-auto border-y border-line py-4 grid grid-cols-3 md:flex md:justify-center md:divide-x md:divide-line"
          >
            {TRUST.map(({ Icon, label }) => (
              <li
                key={label}
                className="flex flex-col md:flex-row items-center gap-1.5 md:gap-2 px-2 md:px-8 text-center text-[12.5px] md:text-[14px] font-bold text-ink-soft leading-snug"
              >
                <Icon className="w-5 h-5 flex-none text-primary" />
                {label}
              </li>
            ))}
          </ul>
        </section>

        {/* ---------------- Follow banner ---------------- */}
        <section className="mx-5 md:mx-10 mt-12 md:mt-16 bg-brand-deep hero-pattern text-white rounded-[2rem] px-7 py-10 md:px-12 md:py-12 flex flex-col md:flex-row items-start md:items-center gap-6 md:gap-10">
          <div className="flex-1">
            <h2 className="font-display text-2xl md:text-[30px] font-extrabold tracking-tight mb-2">
              Never miss a deal
            </h2>
            <p className="text-[14.5px] text-leaf-soft/85 leading-relaxed">
              Follow your favourite takeaways — we&apos;ll notify you the moment they post a new
              offer.
            </p>
          </div>
          <div className="flex gap-3 flex-wrap">
            <Link href="/login" className="btn-sun text-[13px] font-extrabold px-6 py-3.5 rounded-full">
              Create a free account
            </Link>
            <Link
              href="/takeaways"
              className="border-[1.5px] border-white/40 text-white text-[13px] font-extrabold px-6 py-3.5 rounded-full hover:bg-white hover:text-brand-deep transition-colors"
            >
              Browse takeaways
            </Link>
          </div>
        </section>

        {/* ---------------- For takeaway owners: one slim line to the business page ---------------- */}
        <aside aria-label="For takeaway owners" className="mx-5 md:mx-10 mt-4 mb-16 md:mb-20">
          <Link
            href="/business"
            className="group flex items-center justify-center gap-2 min-h-12 px-6 py-3 rounded-full bg-sun-soft text-brand-deeper text-[14.5px] font-extrabold hover:brightness-95 dark:hover:brightness-125 transition-[filter]"
          >
            Own a takeaway? List it free
            <ArrowRightIcon className="w-4 h-4 transition-transform group-hover:translate-x-1" />
          </Link>
        </aside>
      </div>
    </div>
  );
}
