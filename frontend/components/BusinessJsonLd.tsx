import type { Business, Offer } from '@/lib/types';
import { offerHref } from '@/lib/offer-url';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://truoffers.co.uk';

const absolute = (url?: string | null) =>
  !url ? undefined : url.startsWith('http') ? url : `${SITE_URL}${url.startsWith('/') ? '' : '/'}${url}`;

// schema.org wants "Mo-Th 11:00-22:00"; the listing stores "11:00-22:00" (or "Closed") per weekday
const DAY_CODES: Record<string, string> = {
  monday: 'Mo', tuesday: 'Tu', wednesday: 'We', thursday: 'Th', friday: 'Fr', saturday: 'Sa', sunday: 'Su',
};

function openingHours(hours?: Record<string, string>): string[] | undefined {
  if (!hours) return undefined;
  const out = Object.entries(hours)
    .map(([day, value]) => {
      const code = DAY_CODES[day.toLowerCase()];
      const m = /(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})/.exec(value ?? '');
      return code && m ? `${code} ${m[1].padStart(5, '0')}-${m[2].padStart(5, '0')}` : null;
    })
    .filter((v): v is string => !!v);
  return out.length ? out : undefined;
}

/**
 * schema.org structured data per blueprint §17.2 [S5]: a Restaurant (a LocalBusiness) with its address, rating,
 * hours and live offers, rendered as JSON-LD by the server so crawlers see it without running the page's script.
 */
export default function BusinessJsonLd({ business, offers }: { business: Business; offers: Offer[] }) {
  const url = `${SITE_URL}/takeaway/${business.slug}`;
  const image = [business.coverUrl, ...(business.photos ?? []), business.logoUrl].map(absolute).filter(Boolean);
  const data: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Restaurant',
    '@id': `${url}#business`,
    name: business.name,
    url,
    image: image.length ? image : undefined,
    logo: absolute(business.logoUrl),
    servesCuisine: Array.isArray(business.categories)
      ? (business.categories as { name?: string }[]).map((c) => c?.name).filter(Boolean)
      : undefined,
    telephone: business.phone || undefined,
    address: {
      '@type': 'PostalAddress',
      streetAddress: business.address || undefined,
      addressLocality: business.town || undefined,
      postalCode: business.postcode,
      addressCountry: 'GB',
    },
    geo: business.location?.coordinates
      ? { '@type': 'GeoCoordinates', latitude: business.location.coordinates[1], longitude: business.location.coordinates[0] }
      : undefined,
    openingHours: openingHours(business.openingHours),
    description: business.description || undefined,
    sameAs: [business.website, ...Object.values(business.socialLinks ?? {})].filter(Boolean),
  };

  if (business.orderUrl || business.website) {
    data.potentialAction = {
      '@type': 'OrderAction',
      target: business.orderUrl || business.website,
      deliveryMethod: [
        business.delivery !== false ? 'http://purl.org/goodrelations/v1#DeliveryModeOwnFleet' : null,
        business.collection !== false ? 'http://purl.org/goodrelations/v1#DeliveryModePickUp' : null,
      ].filter(Boolean),
    };
  }

  if (business.reviews?.rating > 0 && business.reviews?.count > 0) {
    data.aggregateRating = {
      '@type': 'AggregateRating',
      ratingValue: business.reviews.rating,
      reviewCount: business.reviews.count,
      bestRating: 5,
    };
  }

  if (offers.length > 0) {
    data.makesOffer = offers.map((o) => ({
      '@type': 'Offer',
      name: o.title,
      description: o.description || undefined,
      url: `${SITE_URL}${offerHref(o)}`,
      availability: 'https://schema.org/InStock',
      priceCurrency: 'GBP',
      validFrom: o.startsAt || undefined,
      validThrough: o.endsAt || undefined,
      seller: { '@id': `${url}#business` },
    }));
  }

  return (
    <script
      type="application/ld+json"
      // `<` is escaped so a name containing "</script>" cannot end the tag early
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }}
    />
  );
}
