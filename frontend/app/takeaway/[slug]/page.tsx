import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import BusinessJsonLd from '@/components/BusinessJsonLd';
import JsonLd from '@/components/JsonLd';
import { serverApiResult } from '@/lib/server-api';
import { takeawayDescription, takeawayPlace } from '@/lib/takeaway-seo';
import { townHref } from '@/lib/town-url';
import TakeawayProfile, { type ProfileData } from './TakeawayProfile';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://truoffers.co.uk';

// generateMetadata and the page share one request
const loadProfile = cache((slug: string) => serverApiResult<ProfileData>(`/businesses/${encodeURIComponent(slug)}`));

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const result = await loadProfile(slug);
  if (result.status === 'missing') return { title: 'Takeaway not found', robots: { index: false } };
  // The API didn't answer: nothing to say yet, and above all not "noindex" for a takeaway that is still listed
  if (result.status === 'unavailable') return { title: 'Takeaway offers & deals', alternates: { canonical: `/takeaway/${slug}` } };
  const { business, offers } = result.data;
  const title = `${takeawayPlace(business)} – Offers & Deals`;
  const description = takeawayDescription(business, offers);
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

/**
 * A takeaway's profile. The whole of it is in the HTML (name, offers, menu, address, hours), so someone searching for
 * the takeaway by name can find its offers here; TakeawayProfile then adds what depends on the visitor.
 */
export default async function TakeawayPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const result = await loadProfile(slug);
  if (result.status === 'missing') notFound();
  const now = new Date().toISOString();
  // The API didn't answer the server: the browser asks it again
  if (result.status === 'unavailable') return <TakeawayProfile key={slug} slug={slug} initial={null} now={now} />;

  const { business, offers } = result.data;
  const town = business.town?.trim();
  const trail = [
    { name: 'Takeaways', href: '/takeaways' },
    ...(town ? [{ name: town, href: townHref(town) }] : []),
    { name: business.name, href: `/takeaway/${business.slug}` },
  ];

  return (
    <>
      <BusinessJsonLd business={business} offers={offers} />
      <JsonLd
        data={{
          '@type': 'BreadcrumbList',
          itemListElement: trail.map((step, i) => ({ '@type': 'ListItem', position: i + 1, name: step.name, item: `${SITE_URL}${step.href}` })),
        }}
      />
      <nav aria-label="Breadcrumb" className="mx-auto w-full max-w-5xl px-5 md:px-10 pt-6 -mb-4 text-sm font-bold text-muted">
        <ol className="flex flex-wrap items-center gap-1.5">
          {trail.slice(0, -1).map((step) => (
            <li key={step.href} className="flex items-center gap-1.5">
              <Link href={step.href} className="hover:text-primary">
                {step.name}
              </Link>
              <span aria-hidden="true">/</span>
            </li>
          ))}
          <li aria-current="page">{business.name}</li>
        </ol>
      </nav>
      {/* What is passed here is written into the page's HTML: the email isn't shown, so address harvesters don't get it */}
      <TakeawayProfile key={slug} slug={slug} initial={{ ...result.data, business: { ...business, email: undefined } }} now={now} />
    </>
  );
}
