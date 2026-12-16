'use client';

import type { Business } from '@/lib/types';
import { track } from '@/lib/analytics';
import { googleReviewsUrl } from '@/lib/directions';
import { ExternalIcon } from './icons';

type Props = {
  business: Pick<Business, '_id' | 'name' | 'address' | 'town' | 'postcode' | 'googlePlaceId' | 'reviews'>;
  size?: 'sm' | 'md';
  className?: string;
};

/** Google's "G", in its own colours. */
function GoogleG({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.5 5.5 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.2 3.5-8.8Z" />
      <path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1 .7-2.4 1.1-4 1.1-3.1 0-5.7-2.1-6.7-4.9h-4v3.1A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1Z" />
      <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A11.5 11.5 0 0 0 12 0 12 12 0 0 0 1.3 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8Z" />
    </svg>
  );
}

/**
 * "Google reviews ↗": opens the takeaway on Google Maps, where people read and leave reviews. Shown once the review
 * sync has found the takeaway on Google, so it never leads to an empty search.
 */
export default function GoogleReviewsLink({ business, size = 'md', className = '' }: Props) {
  if (!business.googlePlaceId && !(business.reviews?.rating > 0)) return null;
  const sm = size === 'sm';
  return (
    <a
      href={googleReviewsUrl(business)}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => track('google_reviews_click', { businessId: business._id })}
      aria-label={`Google reviews for ${business.name} (opens Google Maps)`}
      className={`inline-flex items-center gap-1.5 rounded-full border border-primary/40 text-primary font-bold whitespace-nowrap hover:bg-tint-blue hover:border-primary transition-colors ${
        sm ? 'text-[12px] px-2.5 py-1' : 'text-[13px] px-3.5 py-1.5'
      } ${className}`}
    >
      <GoogleG className={sm ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
      Google reviews
      <ExternalIcon className={sm ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
    </a>
  );
}
