'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { useApi } from '@/lib/hooks';
import type { Offer } from '@/lib/types';
import OfferCard from '@/components/OfferCard';
import PageHero from '@/components/PageHero';
import { Alert, btn, EmptyState, SectionTitle, Spinner } from '@/components/ui';

/**
 * The customer's saved offers that are live. One unsaved here stays on the page with an empty heart until they leave,
 * so a slip is undone by tapping again and an open redeem sheet doesn't close.
 */
function SavedOffers() {
  const { user } = useAuth();
  const { data, error } = useApi<{ offers: Offer[] }>('/users/me/saved');

  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <Spinner />;

  const live = new Set(data.offers.map((o) => o._id));
  const notRunning = user?.savedOffers.filter((id) => !live.has(id)).length ?? 0;
  const notRunningLine =
    notRunning === 1 ? '1 offer you saved isn’t running right now.' : `${notRunning} offers you saved aren’t running right now.`;

  if (data.offers.length === 0) {
    return (
      <EmptyState
        title={notRunning > 0 ? 'None of your saved offers are live' : 'You haven’t saved any offers yet'}
        action={
          <Link href="/offers" className={btn.primary}>
            Browse offers
          </Link>
        }
      >
        {notRunning > 0 ? notRunningLine : 'Tap the heart on an offer and it waits for you here for as long as it’s running.'}
      </EmptyState>
    );
  }

  return (
    <section>
      <SectionTitle aside={<Link href="/offers" className={`${btn.link} text-sm`}>All offers</Link>}>Live now</SectionTitle>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {data.offers.map((offer, i) => (
          <OfferCard key={offer._id} offer={offer} index={i} />
        ))}
      </div>
      {notRunning > 0 && <p className="text-sm text-muted mt-6">{notRunningLine}</p>}
    </section>
  );
}

export default function SavedPage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) router.replace('/login?next=/saved');
  }, [loading, user, router]);

  if (loading || !user) return <Spinner />;
  return (
    <div>
      <PageHero title="Saved offers" subtitle="The offers you tapped the heart on, ready when you’re hungry." />
      <div className="mx-auto max-w-7xl px-5 md:px-10 py-10">
        <SavedOffers />
      </div>
    </div>
  );
}
