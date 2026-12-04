'use client';

/** The last few searches in this browser, offered again when the search box is empty. */
export interface RecentSearch {
  label: string;
  href: string;
  kind: 'postcode' | 'town' | 'takeaway';
  // For postcodes and towns: the district, so choosing it again also sets the location pill
  postcode?: string;
}

const KEY = 'truoffers_recent_searches';
const MAX = 5;

export function recentSearches(): RecentSearch[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? (list as RecentSearch[]).slice(0, MAX) : [];
  } catch {
    return [];
  }
}

export function addRecentSearch(item: RecentSearch) {
  try {
    const list = [item, ...recentSearches().filter((r) => r.href !== item.href)].slice(0, MAX);
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable: nothing to remember */
  }
}

export function clearRecentSearches() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
