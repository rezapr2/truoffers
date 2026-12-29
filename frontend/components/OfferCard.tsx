'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, ViewTransition } from 'react';
import { track } from '@/lib/analytics';
import { distanceLabel, isLongLabel, offerBusiness, offerTerms, openStatus, priceText, shownPrice, writtenTerms } from '@/lib/offer-display';
import { offerHref } from '@/lib/offer-url';
import type { Offer } from '@/lib/types';
import BusinessLogo from './BusinessLogo';
import OfferMenu from './OfferMenu';
import OfferTiming from './OfferTiming';
import OfferVisual from './OfferVisual';
import RedeemSheet from './RedeemSheet';
import { SaveOfferHeart } from './SaveOfferButton';
import VerifiedBadge, { FoodbellTag } from './VerifiedBadge';
import { PinIcon } from './icons';

/**
 * One offer: a food photo (or the cuisine illustrated) with the takeaway's logo, the discount as the biggest thing on
 * the card, then who and where: distance, open now, and when the offer can be used (a countdown on its last day). "Tap to redeem" opens the
 * redeem sheet, so the grid never changes size.
 */
export default function OfferCard({
  offer,
  variant = 'default',
  outlineFeatured = false,
  linked = false,
}: {
  offer: Offer;
  index?: number;
  /**
   * `profile`: on the takeaway's own page, where its name, logo, badges and opening hours are already shown. It lists
   * the offer's key terms instead, the same ones as the offer's page.
   */
  variant?: 'default' | 'profile';
  /** Give a featured offer a dashed brand border, so it stands out in a list of offers. */
  outlineFeatured?: boolean;
  /** Make the title a link to the offer's page. The rest of the card still opens the redeem sheet. */
  linked?: boolean;
}) {
  const onProfile = variant === 'profile';
  // The 2px dashed border takes 1px of padding, so a featured card is the same size as the rest
  const frame = outlineFeatured && offer.featured ? 'border-2 border-dashed border-primary p-[11px]' : 'border border-line p-3';
  const [redeeming, setRedeeming] = useState(false);
  const seen = useRef(false);
  const card = useRef<HTMLElement>(null);
  const business = offerBusiness(offer);
  const businessId = typeof offer.businessId === 'string' ? offer.businessId : business._id;
  const distance = distanceLabel(business.distanceMiles);
  const status = openStatus(business);
  const price = shownPrice(offer);
  const rating = business.reviews?.rating;
  const promotedBadge = offer.promoted ? (
    <span className="bg-ink/75 text-white rounded-full px-2.5 py-1 text-[10.5px] font-extrabold uppercase tracking-wide">Promoted</span>
  ) : null;

  // offer_impression when the card is seen
  useEffect(() => {
    const el = card.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !seen.current) {
          seen.current = true;
          track('offer_impression', { offerId: offer._id, businessId });
          obs.disconnect();
        }
      },
      { threshold: 0.4 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [offer._id, businessId]);

  function redeem() {
    // Counted as the old "flip" in Insights
    track('offer_flip', { offerId: offer._id, businessId });
    setRedeeming(true);
  }

  return (
    <article ref={card} onClick={redeem} className={`group min-w-0 bg-card ${frame} rounded-3xl flex flex-col cursor-pointer hover:shadow-lg transition-shadow`}>
      <OfferVisual offer={offer} business={business} className="h-32">
        {/* Four cards to a row leaves about 190px here: one badge and the heart beside the menu, anything more goes below */}
        <div className="absolute top-2.5 left-2.5 flex flex-col items-start gap-1.5">
          <div className="flex items-center gap-1.5">
            {offer.featured ? <span className="bg-primary text-cream rounded-full px-3 py-1 text-[12px] font-extrabold shadow-sm">Featured</span> : promotedBadge}
            <SaveOfferHeart offerId={offer._id} offerTitle={offer.title} className="w-8 h-8 rounded-full bg-card/90 hover:bg-card shadow-sm" />
          </div>
          {offer.featured && promotedBadge}
        </div>
        {!onProfile && rating != null && rating > 0 && (
          <span className="absolute bottom-2.5 right-2.5 bg-card rounded-full px-2.5 py-1 text-[12px] font-extrabold inline-flex items-center gap-1 shadow-sm">
            <span className="text-star">★</span>
            {rating.toFixed(1)}
          </span>
        )}
        <div className="absolute top-2.5 right-2.5">
          <OfferMenu offer={offer} businessId={businessId} businessName={business.name} />
        </div>
      </OfferVisual>

      {!onProfile && (
        <div className="px-2 -mt-6 relative">
          <BusinessLogo business={business} />
        </div>
      )}

      <div className={`px-2 pb-1 flex-1 flex flex-col ${onProfile ? 'pt-3' : 'pt-2'}`}>
        <ViewTransition name={`offer-label-${offer._id}`} share="morph">
          <div className={`font-display font-extrabold text-brand-deep text-balance ${isLongLabel(offer.displayLabel) ? 'text-[23px] leading-[1.1]' : 'text-[30px] leading-[1.05]'}`}>
            {offer.displayLabel}
          </div>
        </ViewTransition>
        <div className="mt-1.5 text-[14.5px] font-bold text-ink-soft line-clamp-2">
          {linked ? (
            <Link href={offerHref(offer)} onClick={(e) => e.stopPropagation()} className="underline underline-offset-2 decoration-line hover:text-primary hover:decoration-primary transition-colors">
              {offer.title}
            </Link>
          ) : (
            offer.title
          )}
        </div>
        {!onProfile && (
          // The name is always shown in full: the badges move to the next line when they don't fit beside it
          <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            <Link
              href={business.slug ? `/takeaway/${business.slug}` : '#'}
              onClick={(e) => e.stopPropagation()}
              className="max-w-full font-extrabold text-[15.5px] leading-snug wrap-anywhere hover:text-primary transition-colors"
            >
              {business.name}
            </Link>
            <VerifiedBadge level={business.verificationLevel} className="text-[11px]" quiet />
            <FoodbellTag show={business.isFoodbellClient} />
          </div>
        )}

        {!onProfile && (distance || status) && (
          <div className="flex items-center gap-x-3 gap-y-1 flex-wrap mt-2.5 text-[12.5px] font-bold text-muted-2">
            {distance && (
              <span className="inline-flex items-center gap-1">
                <PinIcon className="w-3.5 h-3.5" />
                {distance}
              </span>
            )}
            {status && (
              <span className={`inline-flex items-center gap-1.5 ${status.open ? 'text-verified' : ''}`}>
                <span className={`w-2 h-2 rounded-full ${status.open ? 'bg-verified' : 'bg-muted/50'}`} />
                {status.label}
              </span>
            )}
          </div>
        )}
        <OfferTiming offer={offer} countdownOnly={onProfile} className="mt-1.5" />
        {onProfile && <KeyTerms offer={offer} />}

        <div className="mt-auto pt-4 flex items-center justify-between gap-3">
          <span className="min-w-0 flex items-baseline gap-2">
            {price !== undefined && <span className="flex-none font-display text-[20px] font-extrabold text-ink">{priceText(price)}</span>}
            <span className="min-w-0 text-[13px] font-extrabold text-primary truncate">{!onProfile && offer.minOrder > 0 ? `Min order £${offer.minOrder}` : ''}</span>
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              redeem();
            }}
            aria-haspopup="dialog"
            aria-label={`Redeem ${offer.displayLabel}${business.name ? ` at ${business.name}` : ''}`}
            className="flex-none min-h-11 text-[13px] font-extrabold text-white bg-brand hover:bg-brand-dark active:scale-95 rounded-full px-4 py-2 cursor-pointer transition-[background-color,transform]"
          >
            Tap to redeem
          </button>
        </div>
      </div>
      <RedeemSheet offer={offer} open={redeeming} onClose={() => setRedeeming(false)} />
    </article>
  );
}

/** The same key terms as on the offer's page (its "When you can use it" and Terms). */
function KeyTerms({ offer }: { offer: Offer }) {
  const written = writtenTerms(offer);
  return (
    <div className="mt-3 pt-3 border-t border-line text-[12.5px]">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
        {offerTerms(offer).map(({ key, label, value }) => (
          <div key={key}>
            <dt className="font-semibold text-muted">{label}</dt>
            <dd className="font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      {written && (
        <p className="mt-2 text-ink-soft line-clamp-3 wrap-anywhere">
          <span className="font-bold">Terms: </span>
          {written}
        </p>
      )}
    </div>
  );
}

/** A card-shaped placeholder while offers load. */
export function OfferCardSkeleton() {
  return (
    <div aria-hidden="true" className="bg-card border border-line rounded-3xl p-3 flex flex-col animate-pulse">
      <div className="h-32 rounded-2xl bg-surface" />
      <div className="px-2 -mt-6">
        <div className="w-12 h-12 rounded-full bg-page ring-[3px] ring-card" />
      </div>
      <div className="px-2 pt-3 pb-1 flex flex-col gap-2.5">
        <div className="h-7 w-28 rounded-lg bg-surface" />
        <div className="h-4 w-40 rounded bg-surface" />
        <div className="h-3.5 w-52 rounded bg-surface" />
        <div className="h-3.5 w-32 rounded bg-surface" />
        <div className="flex justify-end pt-3">
          <div className="h-9 w-28 rounded-full bg-surface" />
        </div>
      </div>
    </div>
  );
}
