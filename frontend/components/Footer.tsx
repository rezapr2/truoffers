import Link from 'next/link';
import Logo from './Logo';
import { SUPPLIERS_ENABLED } from '@/lib/features';
import { sharedApi } from '@/lib/server-api';
import { townHref } from '@/lib/town-url';

// The footer's link columns. Everything for takeaway owners and suppliers sits under one "For business"
// heading, so customers' links and businesses' links never mix in a single row.
const GROUPS: { heading: string; links: { href: string; label: string; highlight?: boolean }[] }[] = [
  {
    heading: 'Explore',
    links: [
      { href: '/offers', label: 'Offers' },
      { href: '/categories', label: 'Categories' },
      { href: '/takeaways', label: 'Takeaways' },
    ],
  },
  {
    heading: 'TruOffers',
    links: [
      { href: '/blog', label: 'Blog' },
      { href: '/about', label: 'About' },
      { href: '/help', label: 'Help' },
    ],
  },
  {
    heading: 'For business',
    links: [
      { href: '/business', label: 'Add your business', highlight: true },
      { href: '/business/pricing', label: 'Pricing' },
      ...(SUPPLIERS_ENABLED
        ? [
            { href: '/business/suppliers', label: 'Suppliers' },
            { href: '/business/suppliers/join', label: 'Become a supplier' },
          ]
        : []),
    ],
  },
];

// Not real towns, only how two takeaways' addresses were typed. Remove once those addresses are corrected.
const NOT_TOWNS = ['smethwick-s', 'darthmouth-middleway'].map(townHref);

/** The town pages that have a live offer to show, A to Z. */
async function townsWithOffers(): Promise<{ href: string; name: string }[]> {
  const [cities, towns] = await Promise.all([
    sharedApi<{ name: string; slug: string; offers: number }[]>('/businesses/cities', 600),
    sharedApi<{ town: string; offers: number }[]>('/businesses/towns', 600),
  ]);
  // A city's page has the takeaways with its postcodes, whatever town their addresses name, so its own figure decides
  const cityHrefs = new Set((cities ?? []).map((c) => townHref(c.slug)));
  const found = new Map<string, string>();
  for (const c of cities ?? []) if (c.offers > 0) found.set(townHref(c.slug), c.name);
  for (const t of towns ?? []) {
    const href = townHref(t.town);
    if (t.offers > 0 && !cityHrefs.has(href) && !found.has(href)) found.set(href, t.town);
  }
  return [...found]
    .filter(([href]) => !NOT_TOWNS.includes(href))
    .map(([href, name]) => ({ href, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export default async function Footer() {
  // Awaited here rather than streamed in later, so the links are in the page's HTML for search engines
  const towns = await townsWithOffers();

  return (
    <footer className="bg-brand-deep text-white">
      <div className="mx-auto max-w-7xl px-5 md:px-10 pt-12 pb-10 md:pt-16 md:pb-12">
        <div className="grid gap-10 md:grid-cols-[1.4fr_repeat(3,1fr)] mb-10">
          <div>
            <Logo tone="light" />
            <p className="mt-4 text-[13.5px] text-leaf-soft/80 max-w-xs leading-relaxed">
              The UK takeaway offers search engine. Free for customers, free to list — every order
              goes straight to the takeaway.
            </p>
          </div>

          {GROUPS.map((g) => (
            <nav key={g.heading} aria-labelledby={`footer-${g.heading}`}>
              <h2
                id={`footer-${g.heading}`}
                className="text-[12px] font-extrabold uppercase tracking-[0.12em] text-sun mb-3"
              >
                {g.heading}
              </h2>
              <ul className="flex flex-col gap-1">
                {g.links.map((l) => (
                  <li key={l.href}>
                    <Link
                      href={l.href}
                      className={`inline-block py-1.5 text-sm font-bold ${
                        l.highlight ? 'text-sun hover:text-sun-soft' : 'text-leaf-soft/85 hover:text-white'
                      }`}
                    >
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        {towns.length > 0 && (
          <nav aria-labelledby="footer-towns" className="border-t border-white/12 pt-6 mb-6">
            <h2 id="footer-towns" className="text-[12px] font-extrabold uppercase tracking-[0.12em] text-sun mb-3">
              Takeaway offers by town
            </h2>
            <ul className="flex flex-wrap gap-x-6 gap-y-1">
              {towns.map((t) => (
                <li key={t.href}>
                  <Link href={t.href} className="inline-block py-1.5 text-sm font-bold text-leaf-soft/85 hover:text-white">
                    {t.name}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}

        <div className="flex flex-col sm:flex-row sm:justify-between gap-3 text-[13px] font-semibold border-t border-white/12 pt-6 text-leaf-soft/80">
          <span>© 2026 TruOffers.co.uk — Made for independent takeaways</span>
          <span className="flex gap-x-5 gap-y-1 flex-wrap">
            <Link href="/privacy" className="py-1 hover:text-white">Privacy</Link>
            <Link href="/terms" className="py-1 hover:text-white">Terms</Link>
            <Link href="/cookies" className="py-1 hover:text-white">Cookies</Link>
            <Link href="/contact" className="py-1 hover:text-white">Contact</Link>
            <Link href="/removal-request" className="py-1 hover:text-white">Remove a listing</Link>
            <Link href="/bot" className="py-1 hover:text-white">TruOffersBot</Link>
          </span>
        </div>
      </div>
    </footer>
  );
}
