import Link from 'next/link';
import { townHref } from '@/lib/town-url';
import type { Business } from '@/lib/types';
import JsonLd from './JsonLd';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://truoffers.co.uk';

export interface Crumb {
  name: string;
  href: string;
}

/** Takeaways / its town / the takeaway: the way to a takeaway's profile, and to its offers. */
export function takeawayTrail(business: Pick<Business, 'name' | 'slug' | 'town'>): Crumb[] {
  const town = business.town?.trim();
  return [
    { name: 'Takeaways', href: '/takeaways' },
    ...(town ? [{ name: town, href: townHref(town) }] : []),
    { name: business.name, href: `/takeaway/${business.slug}` },
  ];
}

/**
 * Where a page sits in the site, the page itself last. The links and the BreadcrumbList search engines read are made
 * from the same trail, so they always say the same.
 */
export default function Breadcrumbs({ trail, className = '' }: { trail: Crumb[]; className?: string }) {
  return (
    <>
      <JsonLd
        data={{
          '@type': 'BreadcrumbList',
          itemListElement: trail.map((step, i) => ({ '@type': 'ListItem', position: i + 1, name: step.name, item: `${SITE_URL}${step.href}` })),
        }}
      />
      <nav aria-label="Breadcrumb" className={`text-sm font-bold text-muted ${className}`}>
        <ol className="flex flex-wrap items-center gap-1.5">
          {trail.slice(0, -1).map((step) => (
            <li key={step.href} className="flex items-center gap-1.5">
              <Link href={step.href} className="hover:text-primary">
                {step.name}
              </Link>
              <span aria-hidden="true">/</span>
            </li>
          ))}
          <li aria-current="page">{trail.at(-1)?.name}</li>
        </ol>
      </nav>
    </>
  );
}
