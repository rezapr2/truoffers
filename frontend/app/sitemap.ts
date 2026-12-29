import type { MetadataRoute } from 'next';
import { serverApi } from '@/lib/server-api';
import { offerHref } from '@/lib/offer-url';
import { cuisineHref, townsWithOffers, type CityOffers, type CuisinePage, type TownOffers } from '@/lib/town-url';
import { SUPPLIERS_ENABLED } from '@/lib/features';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://truoffers.co.uk';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticPages: MetadataRoute.Sitemap = [
    '',
    '/offers',
    '/takeaways',
    '/categories',
    '/business',
    '/business/pricing',
    ...(SUPPLIERS_ENABLED ? ['/business/suppliers', '/business/suppliers/join', '/business/suppliers/pricing'] : []),
    '/claim-your-business',
    '/about',
    '/blog',
    '/contact',
    '/help',
  ].map((path) => ({
    url: `${SITE_URL}${path}`,
    changeFrequency: path === '' || path === '/offers' ? 'hourly' : 'daily',
    priority: path === '' ? 1 : 0.8,
  }));

  const [listings, cities, towns, cuisines, help, blog] = await Promise.all([
    // Every takeaway and live offer: the directory and offer lists stop at 50 and 100
    serverApi<{ businesses: { slug: string; updatedAt?: string }[]; offers: { _id: string; slug?: string; updatedAt?: string }[] }>('/businesses/sitemap'),
    serverApi<CityOffers[]>('/businesses/cities'),
    serverApi<TownOffers[]>('/businesses/towns'),
    // Only the ones with enough takeaways: the rest are noindex until they have them
    serverApi<CuisinePage[]>('/businesses/cuisine-pages'),
    serverApi<{ slug: string }[]>('/content/help'),
    // Every live post (the paged /blog list stops at 12)
    serverApi<{ slug: string; updatedAt: string; tags: string[] }[]>('/blog/feed/all'),
  ]);
  const posts = Array.isArray(blog) ? blog : [];
  const blogPages: MetadataRoute.Sitemap = [
    ...posts.map((p) => ({ url: `${SITE_URL}/blog/${p.slug}`, lastModified: p.updatedAt, changeFrequency: 'monthly' as const, priority: 0.6 })),
    ...[...new Set(posts.flatMap((p) => p.tags))].map((t) => ({ url: `${SITE_URL}/blog?tag=${encodeURIComponent(t)}`, changeFrequency: 'weekly' as const, priority: 0.4 })),
  ];

  const helpPages: MetadataRoute.Sitemap = (help || []).map((p) => ({ url: `${SITE_URL}/help/${p.slug}`, changeFrequency: 'weekly', priority: 0.5 }));
  // Shareable offer pages, /offer/{id}-{slug}
  const offerPages: MetadataRoute.Sitemap = (listings?.offers ?? []).map((o) => ({
    url: `${SITE_URL}${offerHref(o)}`,
    lastModified: o.updatedAt,
    changeFrequency: 'daily',
    priority: 0.6,
  }));

  const businessPages: MetadataRoute.Sitemap = (listings?.businesses ?? []).map((b) => ({
    url: `${SITE_URL}/takeaway/${b.slug}`,
    lastModified: b.updatedAt,
    changeFrequency: 'daily',
    priority: 0.8,
  }));

  // Only the ones with a live offer: the rest are noindex until they get one
  const townPages: MetadataRoute.Sitemap = townsWithOffers(cities, towns).map(({ href }) => ({
    url: `${SITE_URL}${href}`,
    changeFrequency: 'daily',
    priority: 0.7,
  }));

  const cuisinePages: MetadataRoute.Sitemap = (cuisines ?? []).map((page) => ({
    url: `${SITE_URL}${cuisineHref(page)}`,
    changeFrequency: 'daily',
    priority: 0.7,
  }));

  return [...staticPages, ...townPages, ...cuisinePages, ...businessPages, ...offerPages, ...helpPages, ...blogPages];
}
