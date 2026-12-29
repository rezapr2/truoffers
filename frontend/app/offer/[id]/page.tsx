import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache, Suspense } from 'react';
import Breadcrumbs, { takeawayTrail } from '@/components/Breadcrumbs';
import { offerPrice } from '@/lib/offer-display';
import { offerHref } from '@/lib/offer-url';
import { offerDescription, offerTitle } from '@/lib/offer-wording';
import { serverApiResult } from '@/lib/server-api';
import { postalAddress } from '@/lib/takeaway-wording';
import type { Business, CheckingOffer, EndedOffer, Offer } from '@/lib/types';
import NearbyOffers from './NearbyOffers';
import OfferDetail from './OfferDetail';
import OfferEnded from './OfferEnded';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://truoffers.co.uk';

// generateMetadata and the page share one request. ended=1: an offer that is over comes back as ended, not as a 404.
const loadOffer = cache((id: string) => serverApiResult<Offer | CheckingOffer | EndedOffer>(`/offers/${encodeURIComponent(id)}?ended=1`));

const businessOf = (offer: Offer) => (typeof offer.businessId === 'object' ? (offer.businessId as Business) : null);

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const result = await loadOffer(id);
  // The API didn't answer: not a reason to have search engines drop an offer that may well be live
  if (result.status === 'unavailable') return { title: 'Offer' };
  const offer = result.status === 'ok' ? result.data : null;
  if (!offer) return { title: 'Offer', robots: { index: false } };
  if ('availability' in offer) {
    if (offer.availability === 'checking') return { title: 'Offer', robots: { index: false } };
    return {
      title: `Offer ended: ${offerTitle(offer, offer.business)}`,
      description: `This offer has ended. See the current offers from ${offer.business.name}.`,
      robots: { index: false },
    };
  }
  const business = businessOf(offer);
  const title = offerTitle(offer, business);
  const description = offerDescription(offer, business);
  const canonical = offerHref(offer);
  const image = offer.imageUrl ? (offer.imageUrl.startsWith('/api/') ? `${SITE_URL}${offer.imageUrl}` : offer.imageUrl) : undefined;
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: { type: 'website', url: `${SITE_URL}${canonical}`, title, description, siteName: 'TruOffers', ...(image ? { images: [{ url: image }] } : {}) },
    twitter: { card: image ? 'summary_large_image' : 'summary', title, description },
  };
}

export default async function OfferPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await loadOffer(id);
  if (result.status === 'missing') notFound();
  // Shows "Something went wrong" with Try again (app/error.tsx)
  if (result.status === 'unavailable') throw new Error('The offer could not be loaded');
  const offer = result.data;

  if ('availability' in offer) {
    if (offer.availability === 'ended') return <OfferEnded offer={offer} />;
    // An imported offer the robot could not find on the business's website is hidden while it checks again.
    return (
      <div className="mx-auto max-w-3xl px-5 py-20 text-center">
        <h1 className="font-display text-3xl font-extrabold mb-3">We’re checking this offer</h1>
        <p className="text-muted font-semibold mb-6">It is hidden until we can confirm {offer.business?.name ?? 'the takeaway'} still runs it.</p>
        {offer.business?.slug && (
          <Link href={`/takeaway/${offer.business.slug}`} className="btn-soft font-bold px-6 py-3 rounded-2xl">
            See {offer.business.name}’s other offers
          </Link>
        )}
      </div>
    );
  }

  const business = businessOf(offer);
  const price = offerPrice(offer);
  const url = `${SITE_URL}${offerHref(offer)}`;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Offer',
    name: offerTitle(offer, business),
    // What "Offer details" says on the page (OfferDetail.tsx)
    description: offer.originalText?.trim() || offerDescription(offer, business, { full: true }),
    url,
    ...(price !== undefined ? { price: price.toFixed(2), priceCurrency: 'GBP' } : {}),
    ...(offer.endsAt ? { validThrough: offer.endsAt } : {}),
    ...(offer.startsAt ? { validFrom: offer.startsAt } : {}),
    offeredBy: business
      ? { '@type': 'Restaurant', name: business.name, address: postalAddress(business) }
      : undefined,
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <Breadcrumbs
        trail={[...(business ? takeawayTrail(business) : [{ name: 'Offers', href: '/offers' }]), { name: offer.title, href: offerHref(offer) }]}
        className="mx-auto w-full max-w-5xl px-5 md:px-10 pt-6 -mb-4"
      />
      <OfferDetail
        offer={offer}
        url={url}
        nearby={
          // Not worth holding the offer back for
          <Suspense fallback={null}>
            <NearbyOffers offerId={offer._id} />
          </Suspense>
        }
      />
    </>
  );
}
