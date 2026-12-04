import type { ReactNode } from 'react';
import { responsiveImage } from '@/lib/images';
import CuisineArt from './CuisineArt';

// A warm tint per cuisine, so a page of pictures without photos still varies
const TINTS = ['bg-sun-soft', 'bg-leaf-soft', 'bg-tomato-soft/60', 'bg-tint-peach', 'bg-tint-blue'];
const tintFor = (key: string) => TINTS[[...key].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % TINTS.length];

/**
 * A food photo, or else the cuisine's illustration (CuisineArt, the one icon set, never emoji) on a tint over faint
 * food doodles. Used at the top of offer cards and as the takeaway profile's cover. Badges and buttons go in
 * `children`.
 */
export default function CoverArt({
  photo,
  cuisine,
  tintKey,
  className = 'h-32 rounded-2xl',
  artClass = 'w-20 h-20 right-5',
  sizes = '(min-width: 1024px) 360px, (min-width: 640px) 50vw, 100vw',
  priority = false,
  children,
}: {
  photo?: string | null;
  /** The main cuisine, for the illustration when there's no photo. */
  cuisine?: { slug?: string; name?: string } | null;
  /** Picks the tint: the cuisine's slug, or the takeaway's name. */
  tintKey: string;
  className?: string;
  artClass?: string;
  /** How wide the cover is drawn, for srcset. */
  sizes?: string;
  /** Above the fold (the profile's cover): load at once, it is the page's largest paint. */
  priority?: boolean;
  children?: ReactNode;
}) {
  const img = responsiveImage(photo, sizes);
  return (
    <div className={`relative overflow-hidden ${photo ? 'bg-surface' : `${tintFor(tintKey)} food-pattern`} ${className}`}>
      {photo ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- uploads are resized by the API (lib/images.ts) */}
          <img
            {...img}
            alt=""
            loading={priority ? 'eager' : 'lazy'}
            fetchPriority={priority ? 'high' : 'auto'}
            decoding="async"
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/25 to-transparent" />
        </>
      ) : (
        <span aria-hidden="true" className={`absolute top-1/2 -translate-y-1/2 -rotate-12 drop-shadow-md select-none ${artClass}`}>
          <CuisineArt slug={cuisine?.slug} name={cuisine?.name} className="w-full h-full" />
        </span>
      )}
      {children}
    </div>
  );
}
