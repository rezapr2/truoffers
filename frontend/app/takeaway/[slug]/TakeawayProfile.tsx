'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { track } from '@/lib/analytics';
import { useQrScan } from '@/lib/qr-visit';
import { referralUrl, trackOrderClick } from '@/lib/order-link';
import type { Business, Offer } from '@/lib/types';
import VerifiedBadge, { FoodbellTag } from '@/components/VerifiedBadge';
import { assetUrl } from '@/lib/api';
import { responsiveImage } from '@/lib/images';
import HygieneRating from '@/components/HygieneRating';
import FollowButton from '@/components/FollowButton';
import OfferCard from '@/components/OfferCard';
import BusinessLogo from '@/components/BusinessLogo';
import CoverArt from '@/components/CoverArt';
import TakeawayLocation from '@/components/TakeawayLocation';
import FollowAlerts from '@/components/FollowAlerts';
import { useAuth } from '@/lib/auth-context';
import { directionsUrl, googleReviewsUrl } from '@/lib/directions';
import GoogleReviewsLink from '@/components/GoogleReviewsLink';
import { bankHoliday } from '@/lib/bank-holidays';
import { ukDateInputValue } from '@/lib/dates';
import { deliveryLabel, holidayHoursFrom, mainCuisine, openStatus, shortDay, ukWeekday } from '@/lib/offer-display';
import { aboutTakeaway, fullAddress } from '@/lib/takeaway-wording';
import TakeawayNotFound from './not-found';
import OwnerLink from './OwnerLink';
import { PhoneIcon, PinIcon } from '@/components/icons';

interface MenuItem {
  _id: string;
  name: string;
  description?: string;
  price: number;
  section: string;
}

export interface ProfileData {
  business: Business;
  offers: Offer[];
  menu: MenuItem[];
  // Imported offers hidden while the robot checks whether the takeaway still offers them.
  checkingAvailability?: number;
}

const TABS = ['Offers', 'Menu', 'Reviews', 'Info'] as const;
const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/**
 * The takeaway's profile. It is rendered on the server with everything in it, the tabs not open included, so search
 * engines read all of it.
 */
export default function TakeawayProfile({
  slug,
  initial,
  now: openedAt,
}: {
  slug: string;
  /** Null when the API didn't answer the server: it is then loaded here. */
  initial: ProfileData | null;
  /** The server's clock (ISO), so the page says the same as the HTML it came with. */
  now: string;
}) {
  const [data, setData] = useState<ProfileData | null>(initial);
  const [notFound, setNotFound] = useState(false);
  const [tab, setTab] = useState<(typeof TABS)[number]>('Offers');
  const { user } = useAuth();
  const [alertsOpen, setAlertsOpen] = useState(false);
  // Fixed when the page opens: today's row in the hours, and open/closed
  const [now] = useState(() => new Date(openedAt));
  const businessId = data?.business._id;

  useEffect(() => {
    if (initial) return;
    api<ProfileData>(`/businesses/${encodeURIComponent(slug)}`)
      .then(setData)
      .catch(() => setNotFound(true));
  }, [slug, initial]);

  useEffect(() => {
    if (businessId) track('business_profile_view', { businessId });
  }, [businessId]);
  useQrScan(businessId);

  if (notFound) return <TakeawayNotFound />;
  if (!data) return <div className="py-24 text-center text-muted font-bold">Loading…</div>;

  const { business, offers, menu, checkingAvailability = 0 } = data;
  const cats = Array.isArray(business.categories)
    ? (business.categories as { name?: string }[]).map((c) => c?.name).filter(Boolean).join(' · ')
    : '';
  const sections = [...new Set(menu.map((m) => m.section))];
  const cuisine = mainCuisine(business);
  const hasMenu = menu.length > 0 || !!business.menuPdfUrl;
  const status = openStatus(business, now);
  const today = ukWeekday(now);
  const holidays = holidayHoursFrom(business, now);
  const holidayToday = holidays.find((h) => h.date === ukDateInputValue(now));
  const following = !!user?.followedBusinesses?.includes(business._id);
  const chips = [
    business.delivery !== false ? deliveryLabel(business) : null,
    business.collection !== false ? 'Collection' : null,
    business.minOrder ? `Min order £${business.minOrder}` : null,
  ].filter(Boolean) as string[];

  return (
    <div className="mx-auto max-w-5xl px-5 md:px-10 py-8">
      {/* Header: cover (or the cuisine illustrated), logo, what matters before ordering, and Follow as the main action */}
      <div className="bg-card border border-line rounded-3xl overflow-hidden mb-5">
        <CoverArt
          photo={business.coverUrl || business.photos?.[0]}
          cuisine={cuisine}
          tintKey={cuisine?.slug ?? business.name}
          className="h-36 md:h-52"
          artClass="w-28 h-28 md:w-40 md:h-40 right-8 md:right-16"
          sizes="(min-width: 1024px) 1024px, 100vw"
          priority
        />
        <div className="px-6 md:px-10 pb-7 md:pb-9">
          <div className="-mt-12 md:-mt-14 mb-3 relative">
            <BusinessLogo business={business} size="xl" />
          </div>
          <h1 className="font-display text-2xl md:text-3xl font-extrabold tracking-tight">{business.name}</h1>
          <div className="text-sm font-semibold text-muted mt-1">
            {[cats, [business.town?.trim(), business.postcode].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}
          </div>
          <div className="flex gap-3 mt-2 text-sm font-bold flex-wrap items-center">
            {business.reviews?.rating > 0 && (
              <span className="text-star">
                ★ {business.reviews.rating.toFixed(1)}
                <span className="text-muted font-semibold"> ({business.reviews.count})</span>
              </span>
            )}
            <VerifiedBadge level={business.verificationLevel} />
            <FoodbellTag show={business.isFoodbellClient} />
            {business.followerCount > 0 && <span className="text-muted">{business.followerCount} follower{business.followerCount === 1 ? '' : 's'}</span>}
          </div>
          <GoogleReviewsLink business={business} className="mt-3" />

          {(status || chips.length > 0) && (
            <div className="flex gap-2 mt-4 flex-wrap text-[13px] font-bold">
              {status && (
                <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 ${status.open ? 'bg-verified/10 text-verified' : 'bg-surface text-muted-2'}`}>
                  <span className={`w-2 h-2 rounded-full ${status.open ? 'bg-verified' : 'bg-muted/50'}`} />
                  {status.label}
                </span>
              )}
              {/* One group, so Delivery and Collection wrap together instead of splitting across lines */}
              {chips.length > 0 && (
                <div className="flex gap-2 flex-wrap">
                  {chips.map((c) => (
                    <span key={c} className="rounded-full px-3 py-1.5 bg-surface text-ink-soft">
                      {c}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          <HygieneRating business={business} className="mt-5" />

          <div className="flex gap-3 mt-6 flex-wrap">
            <FollowButton businessId={business._id} businessName={business.name} size="lg" className="w-full sm:w-auto" onFollowed={() => setAlertsOpen(true)} />
            {business.orderUrl && (
              <a
                href={referralUrl(business.orderUrl, 'listing')}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => trackOrderClick(e, business.orderUrl!, 'listing', { businessId: business._id })}
                className="btn-sun flex-1 sm:flex-none text-center font-extrabold text-[15px] px-7 py-3.5 rounded-full"
              >
                Order online
              </a>
            )}
            {business.phone && (
              <a
                href={`tel:${business.phone}`}
                onClick={() => track('call_click', { businessId: business._id })}
                aria-label={`Call ${business.name}`}
                className="inline-flex items-center justify-center gap-2 border border-line bg-card font-bold w-[52px] sm:w-auto sm:px-6 py-3.5 rounded-full hover:border-primary hover:text-primary transition-colors"
              >
                <PhoneIcon className="w-5 h-5 sm:hidden" />
                <span className="hidden sm:inline">Call</span>
              </a>
            )}
            <a
              href={directionsUrl(business)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => track('directions_click', { businessId: business._id })}
              aria-label="Directions"
              className="inline-flex items-center justify-center gap-2 border border-line bg-card font-bold w-[52px] sm:w-auto sm:px-6 py-3.5 rounded-full hover:border-primary hover:text-primary transition-colors"
            >
              <PinIcon className="w-5 h-5 sm:hidden" />
              <span className="hidden sm:inline">Directions</span>
            </a>
          </div>
          {following && (
            <div className="mt-4">
              <FollowAlerts open={alertsOpen} onOpenChange={setAlertsOpen} />
            </div>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1.5 sm:gap-2 mb-6 overflow-x-auto no-scrollbar">
        {TABS.filter((t) => t !== 'Menu' || hasMenu).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`flex-1 sm:flex-none whitespace-nowrap text-[13px] sm:text-sm font-bold px-2 sm:px-5 py-2.5 rounded-full transition-colors cursor-pointer ${
              tab === t ? 'bg-tint-blue text-primary' : 'bg-card border border-line hover:border-primary'
            }`}
          >
            {t === 'Offers' && offers.length > 0
              ? `${offers.length} ${offers.length === 1 ? 'Offer' : 'Offers'}`
              : t}
          </button>
        ))}
      </div>

      {/* Every tab is on the page and all but the open one hidden, so the menu, hours and address can be found too */}
      <section hidden={tab !== 'Offers'}>
        <h2 className="font-display text-xl font-extrabold tracking-tight mb-4">Offers at {business.name}</h2>
        <div className="grid sm:grid-cols-2 gap-4">
          {offers.map((o) => (
            <OfferCard key={o._id} offer={{ ...o, business }} variant="profile" />
          ))}
          {checkingAvailability > 0 && (
            <div className="bg-card rounded-2xl p-6 text-muted font-semibold sm:col-span-2 text-center border border-dashed border-line">
              Checking availability of {checkingAvailability} more offer{checkingAvailability === 1 ? '' : 's'} we found on this takeaway’s website.
            </div>
          )}
          {offers.length === 0 && checkingAvailability === 0 && (
            <div className="bg-card border border-line rounded-2xl p-8 text-muted font-semibold sm:col-span-2 text-center">
              No live offers right now — follow to be notified when one drops.
            </div>
          )}
        </div>
      </section>

      {hasMenu && (
        <section hidden={tab !== 'Menu'}>
          <h2 className="font-display text-xl font-extrabold tracking-tight mb-4">{business.name} menu</h2>
          <div className="flex flex-col gap-6">
            {business.menuPdfUrl && (
              <a href={assetUrl(business.menuPdfUrl)} target="_blank" rel="noopener noreferrer" className="bg-card border border-line rounded-2xl p-5 font-bold text-primary hover:shadow-lg transition-shadow">
                Open the full menu (PDF) →
              </a>
            )}
            {sections.map((section) => (
              <div key={section} className="bg-card border border-line rounded-2xl p-6">
                <h3 className="font-display text-lg font-extrabold mb-4">{section}</h3>
                <div className="flex flex-col gap-3">
                  {menu
                    .filter((m) => m.section === section)
                    .map((item) => (
                      <div key={item._id} className="flex justify-between gap-4">
                        <div>
                          <div className="font-bold text-[15px]">{item.name}</div>
                          {item.description && (
                            <div className="text-[13px] text-muted font-semibold">{item.description}</div>
                          )}
                        </div>
                        <div className="font-extrabold text-[15px] whitespace-nowrap">
                          £{item.price.toFixed(2)}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section hidden={tab !== 'Reviews'} aria-label="Reviews">
        <div className="bg-card border border-line rounded-2xl p-8">
          {business.reviews?.rating > 0 ? (
            <div className="text-center">
              <div className="font-display text-5xl font-extrabold text-star mb-2">
                ★ {business.reviews.rating.toFixed(1)}
              </div>
              <div className="text-muted font-semibold">
                Based on {business.reviews.count} Google reviews
              </div>
              <a
                href={googleReviewsUrl(business)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => track('google_reviews_click', { businessId: business._id })}
                className="inline-block mt-5 border border-line bg-card font-bold px-6 py-3 rounded-full hover:border-primary hover:text-primary transition-colors"
              >
                Read reviews on Google
              </a>
            </div>
          ) : (
            <div className="text-muted font-semibold text-center">No reviews synced yet.</div>
          )}
        </div>
      </section>

      <section hidden={tab !== 'Info'} aria-label="Info">
        <div className="bg-card border border-line rounded-2xl p-8 grid md:grid-cols-2 gap-8">
          <div>
            <h2 className="font-display text-lg font-extrabold mb-3">About</h2>
            <p className="text-[15px] font-semibold text-ink-soft leading-relaxed">
              {business.description?.trim() || aboutTakeaway(business)}
            </p>
            <div className="flex gap-2 mt-4 flex-wrap">
              {business.delivery !== false && <span className="text-[12px] font-extrabold bg-tint-mint text-verified px-2.5 py-1 rounded-full">{deliveryLabel(business)}</span>}
              {business.collection !== false && <span className="text-[12px] font-extrabold bg-tint-mint text-verified px-2.5 py-1 rounded-full">Collection</span>}
              {business.minOrder ? <span className="text-[12px] font-extrabold bg-surface text-ink-soft px-2.5 py-1 rounded-full">Min order £{business.minOrder}</span> : null}
            </div>
            <h2 className="font-display text-lg font-extrabold mt-6 mb-3">Contact</h2>
            <dl className="text-[15px] font-semibold text-ink-soft space-y-1.5">
              <div>{fullAddress(business)}</div>
              {business.phone && <div>{business.phone}</div>}
              {business.website && (
                <a href={business.website} className="text-primary block" target="_blank" rel="noopener noreferrer">
                  {business.website}
                </a>
              )}
              {Object.entries(business.socialLinks ?? {})
                .filter(([, url]) => url)
                .map(([network, url]) => (
                  <a key={network} href={url} className="text-primary block capitalize" target="_blank" rel="noopener noreferrer">
                    {network === 'x' ? 'X (Twitter)' : network}
                  </a>
                ))}
            </dl>
          </div>
          <div>
            <h2 className="font-display text-lg font-extrabold mb-3">Opening hours</h2>
            {business.openingHours || holidays.length > 0 ? (
              <>
                {status && <p className={`text-sm font-extrabold mb-3 ${status.open ? 'text-verified' : 'text-muted-2'}`}>{status.label}</p>}
                {business.openingHours && (
                  <dl className="text-[15px] font-semibold text-ink-soft flex flex-col gap-0.5">
                    {WEEK.map((day) => {
                      const key = day.toLowerCase();
                      const isToday = key === today;
                      return (
                        <div
                          key={day}
                          aria-current={isToday ? 'date' : undefined}
                          className={`flex justify-between gap-6 rounded-xl px-3 py-1.5 -mx-3 ${isToday ? 'bg-tint-blue text-ink font-extrabold' : ''}`}
                        >
                          <dt>
                            {day}
                            {/* The space is for whatever reads the text: search engines and screen readers */}
                            {isToday && <> <span className="ml-1 text-[11px] uppercase tracking-wide text-primary">Today</span></>}
                          </dt>
                          <dd className="text-right">{(isToday && holidayToday?.hours) || business.openingHours?.[key] || 'Not listed'}</dd>
                        </div>
                      );
                    })}
                  </dl>
                )}
                {holidays.length > 0 && (
                  <>
                    <h3 className="text-sm font-extrabold mt-5 mb-2">Holiday hours</h3>
                    <dl className="text-[15px] font-semibold text-ink-soft flex flex-col gap-0.5">
                      {holidays.map(({ date, hours }) => (
                        <div key={date} className="flex justify-between gap-6 py-1.5">
                          <dt>{[shortDay(date), bankHoliday(date, business.postcode)].filter(Boolean).join(' · ')}</dt>
                          <dd className="text-right">{hours}</dd>
                        </div>
                      ))}
                    </dl>
                  </>
                )}
                {business.openingHoursSource === 'website' && <p className="text-[12.5px] text-muted mt-3">From the takeaway’s website.</p>}
                {business.openingHoursSource === 'google' && <p className="text-[12.5px] text-muted mt-3">Hours from Google Maps.</p>}
              </>
            ) : (
              <p className="text-muted font-semibold">Not provided yet.</p>
            )}
          </div>
          {business.photos?.length > 0 && (
            <div className="md:col-span-2">
              <h2 className="font-display text-lg font-extrabold mb-3">Photos</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {business.photos.map((photo) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={photo}
                    {...responsiveImage(photo, '(min-width: 1024px) 240px, (min-width: 640px) 33vw, 50vw', 960)}
                    alt={`Photo from ${business.name}`}
                    loading="lazy"
                    decoding="async"
                    className="w-full aspect-[4/3] object-cover rounded-2xl bg-surface"
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      <TakeawayLocation business={business} />

      <OwnerLink business={business} />
    </div>
  );
}
