// The directory's filters as they appear in its link, shared by the page (server) and its filter bar (client).

export interface DirectoryQuery {
  q: string;
  category: string;
  verified: boolean;
  offers: boolean;
  sort: string;
  /** "Show takeaways everywhere": ignore the saved location's area */
  all: boolean;
}

/** The postcode or district someone searched for ("ls61aa" → "LS6 1AA", "ls6" → "LS6"); undefined for a name. */
export function searchedPostcode(q: string): string | undefined {
  const [, district, rest] = /^([A-Z]{1,2}\d[A-Z\d]?)(?:\s*(\d[A-Z]{2}))?$/.exec(q.trim().toUpperCase()) ?? [];
  return rest ? `${district} ${rest}` : district;
}

/** The directory link for a set of filters; page 1 unless given. */
export function directoryHref(query: DirectoryQuery, page?: number) {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.category) params.set('category', query.category);
  if (query.verified) params.set('verified', '1');
  if (query.offers) params.set('offers', '1');
  if (query.sort) params.set('sort', query.sort);
  if (query.all) params.set('all', '1');
  if (page && page > 1) params.set('page', String(page));
  const qs = params.toString();
  return qs ? `/takeaways?${qs}` : '/takeaways';
}
