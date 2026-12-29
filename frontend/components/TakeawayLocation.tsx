'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import { track } from '@/lib/analytics';
import { directionsUrl } from '@/lib/directions';
import { fullAddress } from '@/lib/takeaway-wording';
import type { Business } from '@/lib/types';
import { PinIcon } from '@/components/icons';

// Leaflet touches `window` — client-only
const LocationMap = dynamic(() => import('@/components/LocationMap'), { ssr: false });

/** Where the takeaway is: its address, a map with a pin, and directions in Google Maps. */
export default function TakeawayLocation({ business }: { business: Business }) {
  // A pin in the middle of the district would send people to the wrong street: then it's the address alone
  const coordinates = business.locationAccuracy === 'postcode' ? business.location?.coordinates : undefined;
  const hasMap = !!coordinates;
  const { postcode = '' } = business;
  const mapBox = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);

  // The map and its tiles load only for visitors who scroll towards them
  useEffect(() => {
    const el = mapBox.current;
    if (!el || near) return;
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && setNear(true), { rootMargin: '300px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, [near, hasMap]);

  return (
    <section aria-labelledby="location" className="bg-card border border-line rounded-3xl overflow-hidden mt-6">
      {coordinates && (
        // `isolate` keeps Leaflet's high z-indexes under the site's header, tab bar and sheets
        <div ref={mapBox} role="region" aria-label={`Map showing where ${business.name} is`} className="isolate h-60 sm:h-80 max-h-[60svh] bg-surface">
          {near && <LocationMap coordinates={coordinates} />}
        </div>
      )}
      <div className="p-6 md:px-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 id="location" className="font-display text-lg font-extrabold mb-1">Location</h2>
          <address className="not-italic text-[15px] font-semibold text-ink-soft">{fullAddress(business).replace(postcode, postcode.replace(' ', '\u00a0'))}</address>
          {coordinates && <p className="text-[12.5px] text-muted mt-1">The pin marks the postcode, so the door may be a little way along.</p>}
        </div>
        <a
          href={directionsUrl(business)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => track('directions_click', { businessId: business._id })}
          className="btn-soft inline-flex items-center justify-center gap-2 shrink-0 font-extrabold text-[15px] px-7 py-3.5 rounded-full"
        >
          <PinIcon className="w-5 h-5" />
          Get directions
          <span className="sr-only"> in Google Maps (opens in a new tab)</span>
        </a>
      </div>
    </section>
  );
}
