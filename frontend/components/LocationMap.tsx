'use client';

import { useMemo, useState } from 'react';
import { MapContainer, Marker, TileLayer } from 'react-leaflet';
import { divIcon } from 'leaflet';
import 'leaflet/dist/leaflet.css';

// Leaflet's own marker image doesn't survive bundling, so the pin is drawn here
const PIN = divIcon({
  className: '',
  iconSize: [40, 48],
  iconAnchor: [20, 46],
  html: `<svg width="40" height="48" viewBox="0 0 40 48" style="filter:drop-shadow(0 3px 4px rgb(0 0 0 / .35))" aria-hidden="true">
    <path d="M20 46S4 31.5 4 18.5a16 16 0 0 1 32 0C36 31.5 20 46 20 46Z" fill="#0F7048" stroke="#fff" stroke-width="2.5"/>
    <circle cx="20" cy="18.5" r="6" fill="#fff"/>
  </svg>`,
});

/**
 * One pin on an OpenStreetMap map (no API key, no cookies). Fills its parent.
 * Rendered client-side only; import with next/dynamic and ssr: false.
 */
export default function LocationMap({ coordinates }: { coordinates: [number, number] }) {
  const [lng, lat] = coordinates;
  const centre = useMemo<[number, number]>(() => [lat, lng], [lat, lng]);
  // On touch screens one finger scrolls the page past the map; two fingers move and zoom it
  const [mouse] = useState(() => window.matchMedia('(pointer: fine)').matches);

  // Leaflet's plus-lighter tile blending draws white seams between tiles on high-density screens: back to normal
  return (
    <MapContainer
      key={`${lat},${lng}`}
      center={centre}
      zoom={16}
      dragging={mouse}
      scrollWheelZoom={false}
      className="h-full w-full [&_.leaflet-tile]:mix-blend-normal! dark:[&_.leaflet-tile-pane]:brightness-75 [&_.leaflet-bar_a]:h-10! [&_.leaflet-bar_a]:w-10! [&_.leaflet-bar_a]:leading-10!"
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
      />
      <Marker position={centre} icon={PIN} interactive={false} keyboard={false} />
    </MapContainer>
  );
}
