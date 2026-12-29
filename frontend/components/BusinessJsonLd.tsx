import type { Business, Offer } from '@/lib/types';
import { hhmm, holidayHoursFrom, hourRanges, offerPrice } from '@/lib/offer-display';
import { offerHref } from '@/lib/offer-url';
import { postalAddress } from '@/lib/takeaway-wording';
import JsonLd from './JsonLd';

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
    .flatMap(([day, value]) => {
      const code = DAY_CODES[day.toLowerCase()];
      if (!code) return [];
      // One entry per sitting; 00:00-23:59 is how schema.org says all day
      return (hourRanges(value) ?? []).map(([open, close]) => `${code} ${hhmm(open)}-${close - open === 24 * 60 ? '23:59' : hhmm(close)}`);
    });
  return out.length ? out : undefined;
}

/** Holiday hours to come, a sitting each. Closed all day is 00:00 to 00:00, as Google asks for it. */
function holidayOpeningHours(business: Business, now: Date) {
  const out = holidayHoursFrom(business, now).flatMap(({ date, hours }) => {
    const ranges = hourRanges(hours);
    return (ranges?.length === 0 ? [[0, 0]] : (ranges ?? [])).map(([open, close]) => ({
      '@type': 'OpeningHoursSpecification',
      validFrom: date,
      validThrough: date,
      opens: hhmm(open),
      closes: close - open === 24 * 60 ? '23:59' : hhmm(close),
    }));
  });
  return out.length ? out : undefined;
}

/**
 * schema.org structured data per blueprint §17.2 [S5]: a Restaurant (a LocalBusiness) with its address, hours and
 * live offers, rendered as JSON-LD by the server so crawlers see it without running the page's script.
 *
 * No aggregateRating, though the blueprint lists one: our ratings are Google's, and Google's review snippet rules
 * don't allow marking up ratings from other websites. The page still shows them to visitors. Only ratings customers
 * leave on TruOffers itself could go here.
 */
export default function BusinessJsonLd({ business, offers, now }: { business: Business; offers: Offer[]; now: Date }) {
  const url = `${SITE_URL}/takeaway/${business.slug}`;
  const image = [business.coverUrl, ...(business.photos ?? []), business.logoUrl].map(absolute).filter(Boolean);
  const cuisines = ((business.categories ?? []) as { name?: string }[]).map((c) => c?.name).filter(Boolean);
  const data: Record<string, unknown> = {
    '@type': 'Restaurant',
    '@id': `${url}#business`,
    name: business.name,
    url,
    image: image.length ? image : undefined,
    logo: absolute(business.logoUrl),
    servesCuisine: cuisines.length ? cuisines : undefined,
    // The PDF the profile's Menu tab links to. Google documents `menu`, not schema.org's newer `hasMenu`
    menu: absolute(business.menuPdfUrl),
    telephone: business.phone || undefined,
    address: postalAddress(business),
    geo: business.location?.coordinates && business.locationAccuracy === 'postcode'
      ? { '@type': 'GeoCoordinates', latitude: business.location.coordinates[1], longitude: business.location.coordinates[0] }
      : undefined,
    openingHours: openingHours(business.openingHours),
    specialOpeningHoursSpecification: holidayOpeningHours(business, now),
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

  if (offers.length > 0) {
    data.makesOffer = offers.map((o) => ({
      '@type': 'Offer',
      // No description: the offer cards don't show it, and this has to match the page
      name: o.title,
      url: `${SITE_URL}${offerHref(o)}`,
      availability: 'https://schema.org/InStock',
      price: offerPrice(o)?.toFixed(2),
      priceCurrency: 'GBP',
      validFrom: o.startsAt || undefined,
      validThrough: o.endsAt || undefined,
      seller: { '@id': `${url}#business` },
    }));
  }

  return <JsonLd data={data} />;
}
