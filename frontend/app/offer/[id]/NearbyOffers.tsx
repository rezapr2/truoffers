import Link from 'next/link';
import OfferCard from '@/components/OfferCard';
import { serverApi } from '@/lib/server-api';
import type { Offer } from '@/lib/types';

// As far as the API looks around a takeaway before it turns to the same cuisine anywhere (OffersService.nearby)
const NEARBY_MILES = 10;

/**
 * Live offers from other takeaways around this one, in the page's HTML and each linked to its own page. Where there are
 * none, the same cuisine further away, and the heading doesn't call those nearby.
 */
export default async function NearbyOffers({ offerId }: { offerId: string }) {
  const offers = (await serverApi<Offer[]>(`/offers/${offerId}/nearby?limit=4`)) ?? [];
  if (offers.length === 0) return null;
  const nearby = offers.filter(({ business }) => business?.distanceMiles != null && business.distanceMiles <= NEARBY_MILES);
  return (
    <section className="mt-12">
      <div className="flex items-baseline justify-between gap-4 mb-5">
        <h2 className="font-display text-2xl font-extrabold tracking-tight">{nearby.length > 0 ? 'More offers nearby' : 'Similar offers further away'}</h2>
        <Link href="/offers" className="text-sm font-bold text-primary flex-none">
          See all offers →
        </Link>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {(nearby.length > 0 ? nearby : offers).map((offer) => (
          <OfferCard key={offer._id} offer={offer} linked />
        ))}
      </div>
    </section>
  );
}
