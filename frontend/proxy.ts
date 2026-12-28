import { NextResponse, type NextRequest } from 'next/server';
import { serverApi } from '@/lib/server-api';

export function proxy(request: NextRequest) {
  return request.nextUrl.pathname.startsWith('/offer/') ? offerPage(request) : cuisinePage(request);
}

/**
 * An offer's address has its title in it, /offer/{id}-{slug}. One with an old title, or with a price written the old way
 * ("over-2000" for £20.00), moves to the current address for good, so links and search results to it keep working.
 */
async function offerPage(request: NextRequest) {
  const [, id, slug] = /^\/offer\/([0-9a-f]{24})-([^/]+)\/?$/i.exec(request.nextUrl.pathname) ?? [];
  // Null when the offer isn't published, or the API didn't answer: the page itself deals with those
  const current = id ? await serverApi<{ slug: string }>(`/offers/${id}/slug`) : null;
  if (!current?.slug || current.slug === slug) return NextResponse.next();
  const address = request.nextUrl.clone();
  address.pathname = `/offer/${id}-${current.slug}`;
  const response = NextResponse.redirect(address, 301);
  // A title changed back moves the other way: a browser that kept the first move would go round in circles
  response.headers.set('Cache-Control', 'no-cache');
  return response;
}

/**
 * A cuisine's page (`?category=pizza`) is kept out of search results until the cuisine has a live offer. It is a header
 * rather than a tag because /offers is built ahead of time, one page for every cuisine; search engines read both alike.
 */
async function cuisinePage(request: NextRequest) {
  const response = NextResponse.next();
  const category = request.nextUrl.searchParams.get('category');
  // Null when the API didn't answer, which says nothing about the cuisine
  const offers = category ? await serverApi<unknown[]>(`/offers?category=${encodeURIComponent(category)}&limit=1`) : null;
  if (offers?.length === 0) response.headers.set('X-Robots-Tag', 'noindex, follow');
  return response;
}

export const config = {
  // Page loads only, not the requests a click or a link in view makes for the same address. Next reads this at build
  // time, so it has to be written out.
  matcher: [
    { source: '/offers', has: [{ type: 'query', key: 'category' }], missing: [{ type: 'header', key: 'rsc' }] },
    { source: '/offer/:path*', missing: [{ type: 'header', key: 'rsc' }] },
    { source: '/takeaways', has: [{ type: 'query', key: 'category' }], missing: [{ type: 'header', key: 'rsc' }] },
  ],
};
