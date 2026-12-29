'use client';

import { Fragment } from 'react';
import Link from 'next/link';
import type { Business, Category } from '@/lib/types';
import { cuisineHref, type CuisinePage } from '@/lib/town-url';
import { responsiveImage } from '@/lib/images';
import FollowButton from './FollowButton';
import GoogleReviewsLink from './GoogleReviewsLink';
import VerifiedBadge, { FoodbellTag } from './VerifiedBadge';

/** With `cuisinePages`, the cuisines that have a page of their own in the town being looked at link to it. */
export default function BusinessCard({ business, cuisinePages = [] }: { business: Business; cuisinePages?: CuisinePage[] }) {
  const cuisines =
    Array.isArray(business.categories) && business.categories.length > 0 && typeof business.categories[0] === 'object'
      ? (business.categories as Category[])
      : [];
  return (
    <div className="bg-card border border-line rounded-2xl p-6 flex gap-4 items-center min-w-0 hover:shadow-lg transition-shadow">
      <div className="w-16 h-16 flex-none rounded-full bg-sun-soft flex items-center justify-center font-display font-extrabold text-xl text-brand-deep overflow-hidden">
        {business.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img {...responsiveImage(business.logoUrl, '64px', 160)} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
        ) : (
          business.name.charAt(0)
        )}
      </div>
      <div className="flex-1 min-w-0">
        {/* Up to two lines, so long names read in full */}
        {business.promoted && <div className="text-[10.5px] font-extrabold uppercase tracking-wide text-muted">Promoted</div>}
        <Link
          href={`/takeaway/${business.slug}`}
          title={business.name}
          className="text-[17px] leading-snug font-extrabold text-ink hover:text-primary transition-colors line-clamp-2 break-words"
        >
          {business.name}
        </Link>
        <div className="text-[13px] font-semibold text-muted truncate">
          {cuisines.map((c, i) => {
            const page = cuisinePages.find((p) => p.cuisine.slug === c.slug);
            return (
              <Fragment key={c.slug}>
                {i > 0 && ', '}
                {page ? (
                  <Link href={cuisineHref(page)} className="underline decoration-line underline-offset-2 hover:text-primary">
                    {c.name}
                  </Link>
                ) : (
                  c.name
                )}
              </Fragment>
            );
          })}
          {cuisines.length > 0 && business.town && ' · '}
          {business.town && `${business.town} ${business.postcodeArea ?? ''}`}
        </div>
        <div className="flex gap-2.5 mt-1.5 text-[13px] font-bold flex-wrap items-center">
          {business.distanceMiles != null && <span className="text-ink-soft whitespace-nowrap">{business.distanceMiles} mi</span>}
          {business.reviews?.rating > 0 && <span className="text-star">★ {business.reviews.rating.toFixed(1)}</span>}
          <VerifiedBadge level={business.verificationLevel} />
          <FoodbellTag show={business.isFoodbellClient} />
          {business.activeOfferCount > 0 && (
            <span className="text-primary">
              {business.activeOfferCount} offer{business.activeOfferCount === 1 ? '' : 's'}
            </span>
          )}
        </div>
        <GoogleReviewsLink business={business} size="sm" className="mt-2.5" />
      </div>
      <div className="flex-none self-start pt-1">
        <FollowButton businessId={business._id} businessName={business.name} />
      </div>
    </div>
  );
}
