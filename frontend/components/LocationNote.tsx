'use client';

import { useSavedLocation } from '@/lib/location';

/**
 * Under a page title: which area the page's links lead to, so the visitor knows the header's location applies here.
 * `withLocation` contains "{label}", replaced by the saved location.
 */
export default function LocationNote({ withLocation, withoutLocation }: { withLocation: string; withoutLocation: string }) {
  const saved = useSavedLocation();
  return <p className="text-[14px] font-bold text-leaf mt-3">{saved ? withLocation.replace('{label}', saved.label) : withoutLocation}</p>;
}
