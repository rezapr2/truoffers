import type { ReactNode } from 'react';
import { HomeIcon, OffersIcon, StoreIcon } from './icons';
import { SUPPLIERS_ENABLED } from '@/lib/features';

export interface NavItem {
  href: string;
  label: string;
  icon: (p: { className?: string }) => ReactNode;
  // Path prefixes that keep the item highlighted, e.g. an offer page still belongs to "Offers"
  match: string[];
}

/** The customer site's main sections. Business pages (pricing, suppliers, adding a takeaway) live under For business. */
export const NAV: NavItem[] = [
  { href: '/', label: 'Home', icon: HomeIcon, match: [] },
  { href: '/offers', label: 'Offers', icon: OffersIcon, match: ['/offers', '/offer/'] },
  { href: '/takeaways', label: 'Takeaways', icon: StoreIcon, match: ['/takeaways', '/takeaway/'] },
];

/** The "For business" area: its landing page and the pages it leads to. */
export const BUSINESS_AREA = ['/business', '/claim-your-business'];

export interface BusinessNavItem {
  href: string;
  label: string;
  /** Highlighted on these paths (exact, or the prefix followed by "/"); the first match in BUSINESS_NAV wins. */
  match: string[];
}

/** The For business sub-navigation: owners first, then the supplier side. */
export const BUSINESS_NAV: BusinessNavItem[] = [
  { href: '/business', label: 'For takeaways', match: ['/business', '/claim-your-business'] },
  { href: '/business/pricing', label: 'Pricing', match: ['/business/pricing'] },
  ...(SUPPLIERS_ENABLED
    ? [
        { href: '/business/suppliers', label: 'Supplier marketplace', match: ['/business/suppliers'] },
        { href: '/business/suppliers/join', label: 'For suppliers', match: ['/business/suppliers/join', '/business/suppliers/pricing'] },
      ]
    : []),
];

const matches = (prefix: string, pathname: string, exact: boolean) => pathname === prefix || (!exact && pathname.startsWith(`${prefix}/`));

/** The most specific item wins, so /business/suppliers/pricing lights up "For suppliers", not the marketplace. */
export function isBusinessNavActive(item: BusinessNavItem, pathname: string) {
  const score = (i: BusinessNavItem) =>
    Math.max(-1, ...i.match.filter((m) => matches(m, pathname, m === '/business')).map((m) => m.length));
  const best = BUSINESS_NAV.reduce((a, b) => (score(b) > score(a) ? b : a));
  return best === item && score(item) >= 0;
}

export const isNavActive = (item: NavItem, pathname: string) =>
  item.href === '/' ? pathname === '/' : item.match.some((prefix) => pathname.startsWith(prefix));

export const inBusinessArea = (pathname: string) => BUSINESS_AREA.some((p) => pathname === p || pathname.startsWith(`${p}/`));
