'use client';

import Link from 'next/link';
import type { Business, Category, Offer } from '@/lib/types';
import { offerHref } from '@/lib/offer-url';
import { isLongLabel, priceText, shownPrice } from '@/lib/offer-display';
import Countdown from './Countdown';
import OfferMenu from './OfferMenu';
import CuisineArt from './CuisineArt';

function offerBusiness(offer: Offer): Partial<Business> {
  if (offer.business) return offer.business;
  if (typeof offer.businessId === 'object') return offer.businessId as Partial<Business>;
  return {};
}

/** The main cuisine, when the listing carries one. Otherwise the deal itself is the artwork. */
function cuisineOf(business: Partial<Business>): Category | null {
  const cats = business.categories;
  if (Array.isArray(cats) && cats.length > 0 && typeof cats[0] === 'object') return (cats as Category[])[0];
  return null;
}

function Stars({ rating }: { rating?: number }) {
  if (!rating) return null;
  const full = Math.round(rating);
  return (
    <span className="inline-flex items-center gap-1 text-[12px] font-extrabold text-muted-2">
      <span className="text-star tracking-[-1px]">{'★'.repeat(full)}{'☆'.repeat(Math.max(0, 5 - full))}</span>
      {rating.toFixed(1)}
    </span>
  );
}

/** A small limited-time offer card, as in the Offers page's "Ending soon" row. */
export default function FlashDealCard({ offer }: { offer: Offer }) {
  const business = offerBusiness(offer);
  const cuisine = cuisineOf(business);
  const rating = business.reviews?.rating;
  const price = shownPrice(offer);
  const longLabel = isLongLabel(offer.displayLabel);

  return (
    <div className="bg-card border border-line rounded-3xl p-3.5 flex gap-3.5 items-center hover:shadow-lg transition-shadow">
      <div className="relative w-[76px] h-[76px] flex-none rounded-2xl bg-leaf-soft flex items-center justify-center px-1.5 text-center">
        {/* A long label would run over the takeaway's name as a sticker: it fills the tile instead */}
        {cuisine && !longLabel ? (
          <>
            <CuisineArt slug={cuisine.slug} name={cuisine.name} className="w-12 h-12 -rotate-6" />
            <span className="absolute -top-1.5 -left-1.5 bg-tomato-strong text-white text-[10px] font-extrabold px-2 py-0.5 rounded-full whitespace-nowrap">
              {offer.displayLabel}
            </span>
          </>
        ) : (
          <span
            title={offer.displayLabel}
            className={`font-display font-extrabold text-brand-deep break-words ${longLabel ? 'text-[11px] leading-[1.15] line-clamp-5' : 'text-[15px] leading-tight'}`}
          >
            {offer.displayLabel}
          </span>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-[13.5px] font-extrabold truncate">
              {business.name}
              {offer.promoted && <span className="ml-1.5 text-[10px] font-extrabold uppercase tracking-wide text-muted">· Promoted</span>}
            </div>
            <div className="text-[12px] text-muted truncate">{offer.title}</div>
          </div>
          <OfferMenu offer={offer} businessId={business._id} businessName={business.name} className="-mt-1 -mr-1 flex-none" />
        </div>
        <div className="mt-1.5 flex items-center gap-2 flex-wrap">
          {price !== undefined && <span className="text-[13px] font-extrabold">{priceText(price)}</span>}
          <Stars rating={rating} />
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          {offer.endsAt ? (
            <Countdown endsAt={offer.endsAt} />
          ) : (
            <span className="text-[11.5px] font-extrabold text-muted-2">
              {business.town ?? 'Ongoing'}
            </span>
          )}
          <Link
            href={offerHref(offer)}
            className="bg-brand text-white text-[11.5px] font-extrabold px-3 py-1.5 rounded-full hover:bg-brand-dark transition-colors whitespace-nowrap"
          >
            View
          </Link>
        </div>
      </div>
    </div>
  );
}
