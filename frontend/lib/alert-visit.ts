'use client';


/**
 * A visit that came from a paid alert ("Quiet-day alert"): the link in it carries the alert's id. Counting what
 * followed is how the takeaway sees what it paid for. The id says which alert, never who opened it, and is kept in
 * memory only, so it is gone when the page is closed or reloaded.
 */
interface AlertVisit {
  alertId: string;
  businessId: string;
}
let visit: AlertVisit | null = null;

/** Notes the alert in the page's address, once, and takes it out so a copied or shared link doesn't carry it. */
export function startAlertVisit(businessId: string): string | null {
  const url = new URL(window.location.href);
  const alertId = url.searchParams.get('alert');
  if (!alertId || !/^[a-f\d]{24}$/.test(alertId)) return null;
  visit = { alertId, businessId };
  url.searchParams.delete('alert');
  window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  return alertId;
}

/** The alert to credit for a click on this takeaway's order or call button. */
export const alertFor = (businessId?: string): string | undefined => (visit && visit.businessId === businessId ? visit.alertId : undefined);
