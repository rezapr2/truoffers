import type { Metadata } from 'next';
import { cache } from 'react';
import { serverApi } from '@/lib/server-api';
import type { Business, Offer } from '@/lib/types';
import BusinessJsonLd from '@/components/BusinessJsonLd';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://truoffers.co.uk';

// The profile page itself renders in the browser (follow state, tabs); this server layout gives it a unique
// title, description and the Restaurant + Offer structured data, so search engines see them in the HTML.
// generateMetadata and the layout share one request.
const loadProfile = cache((slug: string) =>
  serverApi<{ business: Business; offers: Offer[] }>(`/businesses/${encodeURIComponent(slug)}`),
);

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const data = await loadProfile(slug);
  if (!data) return { title: 'Takeaway not found', robots: { index: false } };
  const { business, offers } = data;
  const place = business.town ? `${business.name}, ${business.town}` : business.name;
  const title = `${place} – Offers & Deals`;
  const cuisines = Array.isArray(business.categories)
    ? (business.categories as { name?: string }[]).map((c) => c?.name).filter(Boolean).slice(0, 2).join(' & ')
    : '';
  const lead =
    offers.length > 0
      ? `${offers.length} live offer${offers.length === 1 ? '' : 's'} from ${place}`
      : `Offers, menu and opening hours for ${place}`;
  const description = [
    `${lead}${cuisines ? `, a ${cuisines} takeaway` : ''}.`,
    offers[0] ? `Today: ${offers[0].title}.` : undefined,
    'Order direct, no marketplace mark-ups.',
  ]
    .filter(Boolean)
    .join(' ')
    .slice(0, 160);
  const canonical = `/takeaway/${business.slug}`;
  const image = business.coverUrl || business.photos?.[0];
  const imageUrl = image ? (image.startsWith('http') ? image : `${SITE_URL}${image}`) : undefined;
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      type: 'website',
      url: `${SITE_URL}${canonical}`,
      title: `${title} | TruOffers`,
      description,
      siteName: 'TruOffers',
      ...(imageUrl ? { images: [{ url: imageUrl }] } : {}),
    },
    twitter: { card: imageUrl ? 'summary_large_image' : 'summary', title: `${title} | TruOffers`, description },
  };
}

export default async function TakeawayLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const data = await loadProfile(slug);
  return (
    <>
      {data && <BusinessJsonLd business={data.business} offers={data.offers} />}
      {children}
    </>
  );
}
