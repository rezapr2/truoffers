import type { MetadataRoute } from 'next';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://truoffers.co.uk';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/dashboard', '/admin', '/account', '/following', '/saved', '/login', '/business/login', '/register'],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
