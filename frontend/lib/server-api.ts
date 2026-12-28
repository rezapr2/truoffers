import { headers } from 'next/headers';

// Server-side fetch helper for public (unauthenticated) API data.
// In containers the API is reached directly over the internal network via
// INTERNAL_API_URL, so server renders don't round-trip through the proxy.
const API_URL =
  process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';

export type ServerResult<T> =
  | { status: 'ok'; data: T }
  // The API answered that there is no such thing
  | { status: 'missing' }
  // The API is down, restarting or refusing: says nothing about whether the thing exists
  | { status: 'unavailable' };

/**
 * For pages about one thing (a takeaway, an offer): only `missing` may be shown as "not found" and kept out of search
 * results. Treating a brief API failure the same way would have search engines drop a page that is still there.
 */
export async function serverApiResult<T = unknown>(path: string): Promise<ServerResult<T>> {
  // The visitor's address, as the proxy in front gave it: the API limits requests per address, and without this every
  // page the server renders would count against one address, the web server's own
  const visitor = (await headers()).get('x-forwarded-for');
  try {
    const res = await fetch(`${API_URL}${path}`, { cache: 'no-store', headers: visitor ? { 'x-forwarded-for': visitor } : undefined });
    if (res.ok) return { status: 'ok', data: (await res.json()) as T };
    return { status: res.status === 404 ? 'missing' : 'unavailable' };
  } catch {
    return { status: 'unavailable' };
  }
}

// How long a page waits for data it can do without
const SHARED_TIMEOUT_MS = 5000;

/**
 * For public data that is the same for everyone and shown on every page (the footer). The answer is kept for `seconds`,
 * and the request's headers aren't read, so pages built ahead of time still are. A failure isn't kept. Building the
 * site asks too, for every page: without a time limit, an API that never answers fails the build.
 */
export async function sharedApi<T = unknown>(path: string, seconds: number): Promise<T | null> {
  try {
    const res = await fetch(`${API_URL}${path}`, { next: { revalidate: seconds }, signal: AbortSignal.timeout(SHARED_TIMEOUT_MS) });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

export async function serverApi<T = unknown>(path: string): Promise<T | null> {
  const result = await serverApiResult<T>(path);
  return result.status === 'ok' ? result.data : null;
}
