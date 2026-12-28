'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { useApi } from '@/lib/hooks';
import { useSavedLocation } from '@/lib/location';
import type { Business, Offer } from '@/lib/types';
import BusinessCard from '@/components/BusinessCard';
import LocalDealsToggle from '@/components/LocalDealsToggle';
import OfferCard from '@/components/OfferCard';
import PageHero from '@/components/PageHero';
import { Alert, btn, Card, EmptyState, SectionTitle, Spinner } from '@/components/ui';

/**
 * The empty state's suggestions: the most followed takeaways near the customer (their saved location, else the
 * postcode on their account), or across the UK when we don't know where they are. Following one fills the feed.
 */
function PopularNearby() {
  const { user } = useAuth();
  const location = useSavedLocation();
  const near = location?.postcode ?? location?.area ?? user?.postcode ?? '';
  const { data } = useApi<{ items: Business[]; nearArea?: string }>(
    `/businesses?sort=popular&limit=6${near ? `&near=${encodeURIComponent(near)}` : ''}`,
  );
  if (!data || data.items.length === 0) return null;
  const place = data.nearArea ? (location?.label ?? data.nearArea) : null;
  return (
    <section>
      <SectionTitle aside={<Link href="/takeaways" className={`${btn.link} text-sm`}>See all</Link>}>
        {place ? `Popular near ${place}` : 'Popular takeaways'}
      </SectionTitle>
      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {data.items.map((b) => (
          <BusinessCard key={b._id} business={b} />
        ))}
      </div>
    </section>
  );
}

/** Live offers from the takeaways the customer follows (newest first), then the takeaways themselves. */
function Feed() {
  const { user } = useAuth();
  const { data, error, reload } = useApi<{ offers: Offer[]; businesses: Business[] }>('/users/me/following');
  // Followed or unfollowed here (a suggestion, a card): show the new feed straight away
  const followed = user?.followedBusinesses.join(',') ?? '';
  const loadedFor = useRef(followed);
  useEffect(() => {
    if (loadedFor.current === followed) return;
    loadedFor.current = followed;
    void reload();
  }, [followed, reload]);

  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <Spinner />;

  if (data.businesses.length === 0) {
    return (
      <div className="flex flex-col gap-12">
        <EmptyState
          title="You’re not following any takeaways yet"
          action={
            <div className="flex gap-3 justify-center flex-wrap">
              <Link href="/takeaways" className={btn.primary}>
                Find takeaways
              </Link>
              <Link href="/offers" className={btn.secondary}>
                Browse offers
              </Link>
            </div>
          }
        >
          Tap Follow on a takeaway and its new offers show up here, newest first. We’ll also tell you the moment they post one.
        </EmptyState>
        <PopularNearby />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-12">
      <section>
        <SectionTitle aside={<Link href="/offers" className={`${btn.link} text-sm`}>All offers</Link>}>New from takeaways you follow</SectionTitle>
        {data.offers.length === 0 ? (
          <EmptyState>No live offers from them right now. We’ll tell you as soon as one is posted.</EmptyState>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {data.offers.map((offer, i) => (
              <OfferCard key={offer._id} offer={offer} index={i} />
            ))}
          </div>
        )}
      </section>
      <section>
        <SectionTitle aside={<Link href="/takeaways" className={`${btn.link} text-sm`}>Find more</Link>}>
          Takeaways you follow ({data.businesses.length})
        </SectionTitle>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.businesses.map((b) => (
            <BusinessCard key={b._id} business={b} />
          ))}
        </div>
      </section>
    </div>
  );
}

/** Asks about local deals while they're off; stays for the visit once turned on, so the change can be seen. */
function LocalDealsPrompt() {
  const { user } = useAuth();
  const [asked] = useState(!user?.localDeals);
  if (!asked) return null;
  return (
    <Card className="mb-10">
      <LocalDealsToggle />
    </Card>
  );
}

export default function FollowingPage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) router.replace('/login?next=/following');
  }, [loading, user, router]);

  if (loading || !user) return <Spinner />;
  return (
    <div>
      <PageHero title="Following" subtitle="The latest offers from the takeaways you follow." />
      <div className="mx-auto max-w-7xl px-5 md:px-10 py-10">
        <LocalDealsPrompt />
        <Feed />
      </div>
    </div>
  );
}
