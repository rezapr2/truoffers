import Link from 'next/link';
import OfferCard from '@/components/OfferCard';
import { ukDayMonth } from '@/lib/dates';
import type { EndedOffer } from '@/lib/types';

/** The page of an offer that is over: says so, then shows what the takeaway has on now. Nothing here can be redeemed but those. */
export default function OfferEnded({ offer }: { offer: EndedOffer }) {
  const { business, offers } = offer;
  const profile = `/takeaway/${business.slug}`;
  return (
    <div className="mx-auto max-w-5xl px-5 md:px-10 py-10">
      <div className="bg-surface rounded-3xl px-7 py-10 md:px-12 mb-10">
        <h1 className="font-display text-3xl md:text-4xl font-extrabold tracking-tight mb-3">This offer has ended</h1>
        <p className="text-muted-2 leading-relaxed mb-6">
          “{offer.title}” at {business.name} {offer.endedAt ? `ended on ${ukDayMonth(offer.endedAt, { weekday: 'long', day: 'numeric', month: 'long' })}` : 'is no longer available'}.
        </p>
        <Link href={profile} className="btn-soft inline-block font-bold px-6 py-3 rounded-2xl">
          View {business.name}’s profile
        </Link>
      </div>

      <section>
        <h2 className="font-display text-2xl font-extrabold tracking-tight mb-5">Current offers at {business.name}</h2>
        {offers.length > 0 ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {offers.map((o) => (
              <OfferCard key={o._id} offer={o} variant="profile" />
            ))}
          </div>
        ) : (
          <div className="bg-card border border-line rounded-2xl p-8 text-center font-semibold text-muted">
            No live offers right now.{' '}
            <Link href="/offers" className="font-bold text-primary">
              See offers from other takeaways →
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}
