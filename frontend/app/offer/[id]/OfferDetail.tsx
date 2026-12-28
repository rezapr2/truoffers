'use client';

import Link from 'next/link';
import { useEffect, useState, ViewTransition } from 'react';
import { api } from '@/lib/api';
import { responsiveImage } from '@/lib/images';
import { track } from '@/lib/analytics';
import { endTime, ukDate, ukDayMonth } from '@/lib/dates';
import { offerHref } from '@/lib/offer-url';
import { offerDescription, offerTitle } from '@/lib/offer-wording';
import { referralUrl, trackOrderClick } from '@/lib/order-link';
import type { Business, Offer } from '@/lib/types';
import Countdown from '@/components/Countdown';
import FollowButton from '@/components/FollowButton';
import ReportOffer from '@/components/ReportOffer';
import SaveOfferButton from '@/components/SaveOfferButton';
import VerifiedBadge, { FoodbellTag } from '@/components/VerifiedBadge';
import { CalendarIcon, CheckIcon, ClockIcon, CopyIcon, PhoneIcon, ShareIcon, StoreIcon, TruckIcon, UsersIcon } from '@/components/icons';
import { Modal } from '@/components/ui';
import OfferCard from '@/components/OfferCard';
import { dayList, isLongLabel, lastUsable, openStatus, priceText, shownPrice, validityNow } from '@/lib/offer-display';

function sessionId() {
  try {
    return sessionStorage.getItem('truoffers_sid');
  } catch {
    return null;
  }
}

function ShareButtons({ offer, business }: { offer: Offer; business: Partial<Business> }) {
  const [url, setUrl] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the page's own address is only known in the browser
    setUrl(`${window.location.origin}${offerHref(offer)}`);
  }, [offer]);
  const text = `${offer.displayLabel} at ${business.name}: ${offer.title}`;
  const shared = (network: string) => track('share_offer', { offerId: offer._id, businessId: business._id, metadata: { network } });
  const link = 'w-10 h-10 rounded-full border border-line bg-card flex items-center justify-center text-[13px] font-extrabold hover:border-primary hover:text-primary transition-colors';
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="text-sm font-bold text-muted mr-1">Share</span>
      {typeof navigator !== 'undefined' && 'share' in navigator && (
        <button
          aria-label="Share"
          className={`${link} cursor-pointer`}
          onClick={() => {
            shared('native');
            void navigator.share({ title: text, url }).catch(() => {});
          }}
        >
          <ShareIcon className="w-4 h-4" />
        </button>
      )}
      <a aria-label="Share on WhatsApp" className={link} target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`} onClick={() => shared('whatsapp')}>
        WA
      </a>
      <a aria-label="Share on Facebook" className={link} target="_blank" rel="noopener noreferrer" href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`} onClick={() => shared('facebook')}>
        f
      </a>
      <a aria-label="Share on X" className={link} target="_blank" rel="noopener noreferrer" href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`} onClick={() => shared('x')}>
        X
      </a>
      <button
        aria-label="Copy link"
        className={`${link} cursor-pointer`}
        onClick={async () => {
          shared('copy');
          try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
          } catch {
            /* clipboard unavailable */
          }
        }}
      >
        <CopyIcon className="w-4 h-4" />
      </button>
      {copied && <span className="text-[12px] font-bold text-verified">Link copied</span>}
    </div>
  );
}

export default function OfferDetail({ offer }: { offer: Offer }) {
  const business = (typeof offer.businessId === 'object' ? offer.businessId : {}) as Partial<Business>;
  const offeredBy = business.name ? { name: business.name, town: business.town } : null;
  const [copied, setCopied] = useState(false);
  const [toast, setToast] = useState(false);
  const [showScreen, setShowScreen] = useState(false);
  const [nearby, setNearby] = useState<Offer[] | null>(null);
  // The time the page opened, so "valid now" and the countdown choice don't change between renders
  const [now] = useState(() => new Date());
  const orderUrl = offer.redemptionUrl || business.orderUrl;

  useEffect(() => {
    track('offer_detail_view', { offerId: offer._id, businessId: business._id });
  }, [offer._id, business._id]);

  // "More offers nearby"
  useEffect(() => {
    void api<Offer[]>(`/offers/${offer._id}/nearby?limit=4`).then(setNearby).catch(() => setNearby([]));
  }, [offer._id]);

  // The copied-code notice stays a few seconds, long enough to tap through to the order site
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(false), 8000);
    return () => clearTimeout(t);
  }, [toast]);

  function redeemed(channel: string) {
    track('redeem_click', { offerId: offer._id, businessId: business._id, metadata: { channel } });
    void api(`/offers/${offer._id}/redeem`, { method: 'POST', body: JSON.stringify({ sessionId: sessionId(), channel }) }).catch(() => {});
  }

  async function copyCode() {
    if (!offer.code) return;
    track('code_copy', { offerId: offer._id, businessId: business._id });
    redeemed('code_copy');
    try {
      await navigator.clipboard.writeText(offer.code);
      setCopied(true);
      setToast(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore */
    }
  }

  function orderClicked(e: React.MouseEvent<HTMLAnchorElement>) {
    if (!orderUrl) return;
    trackOrderClick(e, orderUrl, offer._id, { offerId: offer._id, businessId: business._id });
    if (offer.redemptionType === 'direct_link') redeemed('order_link');
  }

  function callClicked() {
    track('call_click', { offerId: offer._id, businessId: business._id });
    redeemed('call');
  }

  const validity = validityNow(offer, now);
  const price = shownPrice(offer);
  const longLabel = isLongLabel(offer.displayLabel);
  const status = openStatus(business.openingHours, now);
  const days = offer.eligibleWeekdays?.length ? dayList(offer.eligibleWeekdays) : '';
  const hours = offer.dailyStartTime && offer.dailyEndTime ? `${offer.dailyStartTime}–${offer.dailyEndTime}` : '';
  // A countdown when the end is close; a date otherwise
  const last = lastUsable(offer);
  const endsSoon = !!last && last.getTime() - now.getTime() < 3 * 24 * 3600_000;
  const canOrder = !!orderUrl && offer.redemptionType !== 'phone';
  // Offers are online: Call is only offered when calling is how the offer is redeemed
  const canCall = !!business.phone && offer.redemptionType === 'phone';
  const hasBarAction = (offer.redemptionType === 'code' && !!offer.code) || offer.redemptionType === 'show_in_store' || canOrder || canCall;


  return (
    <div className="mx-auto max-w-5xl px-5 md:px-10 py-10">
      <div className="relative overflow-hidden bg-sun-soft rounded-3xl px-7 py-10 md:px-12 mb-6">
        {offer.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img {...responsiveImage(offer.imageUrl, '(min-width: 1024px) 512px, 50vw')} alt="" fetchPriority="high" decoding="async" className="absolute inset-y-0 right-0 w-1/2 h-full object-cover hidden md:block [mask-image:linear-gradient(to_right,transparent,black_35%)]" />
        )}
        <div className="relative max-w-xl">
          {/* Shares its name with the offer card's label, so it morphs from the list into this heading */}
          <ViewTransition name={`offer-label-${offer._id}`} share="morph">
            <div className={`font-display font-extrabold text-primary mb-3 text-balance ${longLabel ? 'text-4xl md:text-5xl' : 'text-5xl md:text-6xl'}`}>{offer.displayLabel}</div>
          </ViewTransition>
          <h1 className="font-display text-2xl md:text-3xl font-extrabold tracking-tight text-balance">{offerTitle(offer, offeredBy)}</h1>
          <div className="mt-5 flex items-center gap-x-4 gap-y-3 flex-wrap">
            {price !== undefined && <span className="font-display text-3xl font-extrabold">{priceText(price)}</span>}
            <span
              className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-extrabold ${
                validity.tone === 'now' ? 'bg-verified text-white' : validity.tone === 'later' ? 'bg-card text-[#8A5A0B]' : 'bg-ink/80 text-white'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-current" />
              {validity.label}
            </span>
            {offer.endsAt && validity.tone !== 'off' &&
              (endsSoon ? (
                <Countdown endsAt={last!.toISOString()} size="lg" label="Ends in" />
              ) : (
                <span className="text-sm font-extrabold">Ends {ukDayMonth(offer.endsAt, { weekday: 'long', day: 'numeric', month: 'long' }, now)}</span>
              ))}
          </div>
        </div>
      </div>

      <div className="grid md:grid-cols-[1fr_320px] gap-5 items-start">
        <div className="bg-card border border-line rounded-3xl p-7">
          <h2 className="font-display text-xl font-extrabold mb-4">How to redeem</h2>
          {offer.redemptionType === 'code' && offer.code && (
            <div className="mb-5">
              <button onClick={copyCode} className="inline-flex items-center gap-3 bg-brand-deep text-white font-display font-extrabold text-2xl px-6 py-3 rounded-2xl cursor-pointer hover:bg-brand transition-colors">
                {offer.code}
                <span className="text-xs font-sans font-bold opacity-70">{copied ? 'Copied!' : 'tap to copy'}</span>
              </button>
              <p className="text-sm text-muted mt-2">Copy the code, then order online.</p>
            </div>
          )}
          {offer.redemptionType === 'show_in_store' && (
            <div className="mb-5">
              <button
                onClick={() => {
                  redeemed('show_in_store');
                  setShowScreen(true);
                }}
                className="btn-soft font-bold px-6 py-3 rounded-2xl cursor-pointer"
              >
                Show this in store
              </button>
              <p className="text-sm text-muted mt-2">Opens a full-screen card to show at the counter.</p>
            </div>
          )}
          {offer.redemptionType === 'phone' && (
            <p className="font-bold mb-4">
              Call {business.name}
              {business.phone ? ` on ${business.phone}` : ''} and mention <span className="text-primary">TruOffers</span>.
            </p>
          )}
          {offer.redemptionType === 'direct_link' && <p className="font-bold mb-4">Order through the button below; the discount is applied on the takeaway’s own site.</p>}

          <ValidityPanel
            days={days}
            hours={hours}
            endsAt={offer.endsAt}
            channels={[offer.collection && 'Collection', offer.delivery && 'Delivery'].filter(Boolean).join(' & ')}
            minOrder={offer.minOrder}
            newCustomersOnly={!!offer.newCustomersOnly}
            openLabel={status?.label}
            open={status?.open}
            maxRedemptions={offer.maxRedemptions}
            redemptionCount={offer.redemptionCount}
          />
          {offer.terms && (
            <p className="text-sm text-ink-soft mb-6">
              <span className="font-extrabold">Terms: </span>
              {offer.terms}
            </p>
          )}

          <div className="flex gap-3 flex-wrap">
            {orderUrl && offer.redemptionType !== 'phone' && (
              <a
                href={referralUrl(orderUrl, offer._id)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={orderClicked}
                className="btn-soft font-bold px-7 py-3.5 rounded-2xl"
              >
                Order online
              </a>
            )}
            {canCall && (
              <a
                href={`tel:${business.phone!.replace(/\s+/g, '')}`}
                onClick={callClicked}
                className="border border-line bg-card font-bold px-7 py-3.5 rounded-full hover:border-primary hover:text-primary transition-colors"
              >
                Call {business.phone}
              </a>
            )}
          </div>

          <div className="mt-8 pt-5 border-t border-line flex items-center justify-between gap-4 flex-wrap">
            <ShareButtons offer={offer} business={business} />
            <div className="flex items-center gap-4 flex-wrap">
              <SaveOfferButton offerId={offer._id} offerTitle={offer.title} />
              <ReportOffer offerId={offer._id} offerTitle={offer.title} />
            </div>
          </div>
        </div>

        <aside className="bg-card border border-line rounded-3xl p-7 h-fit">
          <div className="w-16 h-16 rounded-full bg-sun-soft flex items-center justify-center font-display font-extrabold text-2xl text-brand-deep mb-3 overflow-hidden">
            {business.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img {...responsiveImage(business.logoUrl, '64px', 160)} alt="" decoding="async" className="w-full h-full object-cover" />
            ) : (
              business.name?.charAt(0)
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <Link href={`/takeaway/${business.slug}`} className="text-lg font-extrabold hover:text-primary transition-colors">
              {business.name}
            </Link>
            {business._id && <FollowButton businessId={business._id} businessName={business.name} />}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <VerifiedBadge level={business.verificationLevel} className="text-[13px]" />
            <FoodbellTag show={business.isFoodbellClient} />
          </div>
          <div className="text-sm font-semibold text-muted mt-2">
            {business.town} {business.postcode}
          </div>
          {business.reviews && business.reviews.rating > 0 && (
            <div className="text-sm font-bold text-star mt-1">
              ★ {business.reviews.rating.toFixed(1)} <span className="text-muted font-semibold">({business.reviews.count} reviews)</span>
            </div>
          )}
          <Link href={`/takeaway/${business.slug}`} className="mt-5 block text-center border border-line bg-card font-bold px-5 py-3 rounded-full hover:border-primary hover:text-primary transition-colors">
            View full profile
          </Link>
        </aside>

        {/* The offer in the takeaway's own words. The heading above is written from its fields. */}
        <section className="bg-card border border-line rounded-3xl p-7 md:col-start-1">
          <h2 className="font-display text-xl font-extrabold mb-3">Offer details</h2>
          <p className="text-ink-soft leading-relaxed whitespace-pre-line wrap-anywhere">{offer.originalText?.trim() || offerDescription(offer, offeredBy, { full: true })}</p>
        </section>
      </div>

      <Modal open={showScreen} onClose={() => setShowScreen(false)} title="Show this at the counter">
        <div className="bg-brand-deep text-white rounded-3xl p-8 text-center">
          <div className="text-sun text-sm font-extrabold uppercase tracking-wide">{business.name}</div>
          <div className={`font-display font-extrabold my-3 text-balance ${longLabel ? 'text-4xl' : 'text-5xl'}`}>{offer.displayLabel}</div>
          <div className="text-lg font-bold">{offer.title}</div>
          {price !== undefined && <div className="font-display text-2xl font-extrabold text-sun mt-2">{priceText(price)}</div>}
          {offer.terms && <div className="text-leaf-soft/85 text-sm mt-3">{offer.terms}</div>}
          <div className="text-[12px] text-leaf-soft/70 mt-5">TruOffers · {new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</div>
        </div>
      </Modal>

      {/* More offers nearby (or of the same cuisine) */}
      {nearby && nearby.length > 0 && (
        <section className="mt-12">
          <div className="flex items-baseline justify-between gap-4 mb-5">
            <h2 className="font-display text-2xl font-extrabold tracking-tight">More offers nearby</h2>
            <Link href="/offers" className="text-sm font-bold text-primary flex-none">
              See all offers →
            </Link>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {nearby.map((o) => (
              <OfferCard key={o._id} offer={o} />
            ))}
          </div>
        </section>
      )}

      {/* Phones: the ways to redeem stay at hand while scrolling (in place of the tab bar on offer pages) */}
      {hasBarAction && (
        <div className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-card/95 backdrop-blur border-t border-line px-3 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))]">
          <div className="flex gap-2">
            {offer.redemptionType === 'code' && offer.code && (
              <button
                type="button"
                onClick={copyCode}
                className="flex-1 min-w-0 h-11 inline-flex items-center justify-center gap-2 bg-brand-deep text-white rounded-full text-[14px] font-extrabold cursor-pointer"
              >
                {copied ? <CheckIcon key="copied" className="w-4 h-4 flex-none pop-in" /> : <CopyIcon key="copy" className="w-4 h-4 flex-none" />}
                <span className="truncate" aria-live="polite">{copied ? 'Copied' : `Copy ${offer.code}`}</span>
              </button>
            )}
            {offer.redemptionType === 'show_in_store' && (
              <button
                type="button"
                onClick={() => {
                  redeemed('show_in_store');
                  setShowScreen(true);
                }}
                className="flex-1 min-w-0 h-11 bg-brand-deep text-white rounded-full text-[14px] font-extrabold cursor-pointer"
              >
                Show in store
              </button>
            )}
            {canOrder && (
              <a
                href={referralUrl(orderUrl!, offer._id)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={orderClicked}
                className="btn-sun flex-1 min-w-0 h-11 inline-flex items-center justify-center rounded-full text-[14px] font-extrabold"
              >
                Order online
              </a>
            )}
            {canCall && (
              <a
                href={`tel:${business.phone!.replace(/\s+/g, '')}`}
                onClick={callClicked}
                className="flex-1 h-11 inline-flex items-center justify-center gap-2 bg-brand-deep text-white rounded-full text-[14px] font-extrabold"
              >
                <PhoneIcon className="w-4 h-4" />
                Call {business.name}
              </a>
            )}
          </div>
        </div>
      )}

      {/* After copying the code: the next step is ordering */}
      {toast && (
        <div
          role="status"
          className="fixed z-[80] left-1/2 -translate-x-1/2 bottom-[calc(5rem+env(safe-area-inset-bottom))] lg:bottom-6 w-[calc(100%-2rem)] max-w-md bg-ink text-white rounded-2xl shadow-lg px-5 py-3.5 flex items-center gap-3 text-sm font-bold"
        >
          <span className="flex-1">Code copied ✓{canOrder ? ' Paste it when you order.' : ''}</span>
          {canOrder && (
            <a href={referralUrl(orderUrl!, offer._id)} target="_blank" rel="noopener noreferrer" onClick={orderClicked} className="flex-none text-sun underline underline-offset-2">
              Open order site →
            </a>
          )}
          <button type="button" onClick={() => setToast(false)} aria-label="Dismiss" className="text-white/70 hover:text-white cursor-pointer px-1">
            ×
          </button>
        </div>
      )}
    </div>
  );
}

/** "When you can use it": days, times, end date, channel, minimum order, who for, and how many are left. */
function ValidityPanel({
  days,
  hours,
  endsAt,
  channels,
  minOrder,
  newCustomersOnly,
  openLabel,
  open,
  maxRedemptions,
  redemptionCount,
}: {
  days: string;
  hours: string;
  endsAt?: string;
  channels: string;
  minOrder: number;
  newCustomersOnly: boolean;
  openLabel?: string;
  open?: boolean;
  maxRedemptions: number;
  redemptionCount: number;
}) {
  const rows: [React.ReactNode, string, React.ReactNode][] = [
    [<CalendarIcon key="d" className="w-4 h-4" />, 'Days', days || 'Every day'],
    [<ClockIcon key="t" className="w-4 h-4" />, 'Times', hours || 'Any time they’re open'],
    [<CalendarIcon key="e" className="w-4 h-4" />, 'Ends', endsAt ? [ukDate(endsAt, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }), endTime(endsAt)].filter(Boolean).join(', ') : 'No end date'],
    [channels.includes('Delivery') ? <TruckIcon key="c" className="w-4 h-4" /> : <StoreIcon key="c" className="w-4 h-4" />, 'For', channels || '—'],
  ];
  if (minOrder > 0) rows.push([<StoreIcon key="m" className="w-4 h-4" />, 'Min order', `£${minOrder}`]);
  if (newCustomersOnly) rows.push([<UsersIcon key="n" className="w-4 h-4" />, 'Who', 'New customers only']);
  if (openLabel) rows.push([<ClockIcon key="o" className="w-4 h-4" />, 'Takeaway', <span key="ol" className={open ? 'text-verified' : ''}>{openLabel}</span>]);

  const left = Math.max(0, maxRedemptions - (redemptionCount ?? 0));
  const low = left <= Math.max(5, Math.round(maxRedemptions * 0.2));
  return (
    <section className="bg-surface rounded-2xl p-5 mb-6">
      <h3 className="font-extrabold mb-3">When you can use it</h3>
      <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
        {rows.map(([icon, label, value]) => (
          <div key={label} className="flex items-start gap-2.5">
            <span className="text-muted mt-0.5">{icon}</span>
            <div>
              <dt className="text-[12px] font-extrabold uppercase tracking-wide text-muted">{label}</dt>
              <dd className="font-bold">{value}</dd>
            </div>
          </div>
        ))}
      </dl>
      {maxRedemptions > 0 && (
        <div className="mt-5">
          <div className="flex items-baseline justify-between text-sm font-extrabold">
            <span className={low ? 'text-tomato' : ''}>{left === 0 ? 'All claimed' : low ? `Only ${left} left` : `${left} of ${maxRedemptions} left`}</span>
            <span className="text-[12px] text-muted font-bold">{redemptionCount ?? 0} claimed</span>
          </div>
          <div className="h-2.5 rounded-full bg-card mt-1.5 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={maxRedemptions} aria-valuenow={redemptionCount ?? 0} aria-label="Claimed so far">
            <div className={`h-full rounded-full ${low ? 'bg-tomato' : 'bg-primary'}`} style={{ width: `${Math.min(100, ((redemptionCount ?? 0) / maxRedemptions) * 100)}%` }} />
          </div>
        </div>
      )}
    </section>
  );
}
