import { cookies } from 'next/headers';
import { LOCATION_COOKIE } from './location-cookie';

/** The visitor's saved location (set in the browser by the header's location pill), for server-rendered pages. */
export async function serverLocation(): Promise<{ label: string; near: string } | null> {
  const raw = (await cookies()).get(LOCATION_COOKIE)?.value;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(raw)) as { label?: unknown; near?: unknown };
    return typeof parsed.label === 'string' && typeof parsed.near === 'string' ? { label: parsed.label, near: parsed.near } : null;
  } catch {
    return null;
  }
}
