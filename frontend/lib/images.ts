import { assetUrl } from './api';

// The widths the API makes (backend storage.service.ts VARIANT_WIDTHS)
const WIDTHS = [160, 320, 640, 960, 1280, 1920];

const RESIZABLE = /^\/api\/files\/public\/\d{4}\/\d{2}\/[a-f0-9]{32}\.(jpg|png|webp)$/;

/**
 * `src`, `srcSet` and `sizes` for an uploaded photo or logo: the API sends each width as AVIF or WebP (whichever
 * the browser accepts), so a phone downloads a small modern file, not the original upload. External images
 * (imported from a takeaway's site) are passed through as they are.
 *
 * `sizes` is how wide the image is drawn, e.g. "(min-width: 1024px) 33vw, 100vw"; `max` is the widest copy worth
 * sending (a 56px logo never needs more than 160px).
 */
export function responsiveImage(url: string | null | undefined, sizes: string, max = 1920): { src?: string; srcSet?: string; sizes?: string } {
  const src = assetUrl(url);
  if (!url || !src || !RESIZABLE.test(url)) return { src };
  const widths = WIDTHS.filter((w) => w <= max);
  return {
    src: `${src}?w=${widths[widths.length - 1]}`,
    srcSet: widths.map((w) => `${src}?w=${w} ${w}w`).join(', '),
    sizes,
  };
}
