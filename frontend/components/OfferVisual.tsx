import type { ReactNode } from 'react';
import { mainCuisine, offerPhoto } from '@/lib/offer-display';
import type { Business, Offer } from '@/lib/types';
import CoverArt from './CoverArt';

/** The picture at the top of an offer card: the offer's or takeaway's food photo, or its cuisine illustrated. */
export default function OfferVisual({ offer, business, className = 'h-32', children }: { offer: Offer; business: Partial<Business>; className?: string; children?: ReactNode }) {
  const cuisine = mainCuisine(business);
  return (
    <CoverArt photo={offerPhoto(offer, business)} cuisine={cuisine} tintKey={cuisine?.slug ?? business.name ?? ''} className={`rounded-2xl ${className}`}>
      {children}
    </CoverArt>
  );
}
