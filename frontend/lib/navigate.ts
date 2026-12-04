'use client';

/**
 * Go to `href`. When only the query changes on the current page, use the browser's history API (Next keeps
 * useSearchParams in sync with it): a router.push that only changed the query on the Offers page didn't navigate in
 * production builds. Anything else goes through the router as usual.
 */
export function goTo(router: { push: (href: string) => void }, href: string) {
  const target = new URL(href, window.location.origin);
  if (target.pathname === window.location.pathname) window.history.pushState(null, '', `${target.pathname}${target.search}`);
  else router.push(href);
}
