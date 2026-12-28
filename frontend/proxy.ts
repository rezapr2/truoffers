import { NextResponse, type NextRequest } from 'next/server';
import { serverApi } from '@/lib/server-api';

/**
 * A cuisine's page (`?category=pizza`) is kept out of search results until the cuisine has a live offer. It is a header
 * rather than a tag because /offers is built ahead of time, one page for every cuisine; search engines read both alike.
 */
export async function proxy(request: NextRequest) {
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
    { source: '/takeaways', has: [{ type: 'query', key: 'category' }], missing: [{ type: 'header', key: 'rsc' }] },
  ],
};
