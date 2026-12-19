import type { CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';
import { normaliseUrl, siteDomainOf } from '../safety/url';
import { bucketDomainOf } from './embedded-data';
import { BUSINESS_TYPE, jsonLdNodes } from './jsonld';

export interface LogoCandidate {
  url: string;
  // Where on the homepage it was found: jsonld:logo, jsonld:image, html:header_logo, html:apple_touch_icon or html:icon
  method: string;
}

const MAX_CANDIDATES = 6;
const ORGANISATION_TYPE = /^(?:Organization|Corporation|OnlineBusiness)$/i;
// SVG and ICO aren't kept (an SVG can carry scripts and links; an ICO is a bundle of tiny icons)
const UNUSABLE_FORMAT = /\.(?:svg|svgz|ico|gif)$/i;
// Badges and logos of other companies that takeaways put on their pages: ordering apps, card schemes, app
// stores, social networks, review sites and the food hygiene scheme
const SOMEONE_ELSES = new RegExp(
  [
    'just-?eat', 'deliveroo', 'uber-?eats', 'hungry-?house', 'foodhub', 'grub24', 'feedme', 'mealzo', 'order-?yoyo', 'menulog', 'kuick',
    'app-?store', 'apple-?pay', 'google-?pay', 'google-?play', 'play-?store', 'get-?it-?on', 'download-?on',
    'visa', 'master-?card', 'maestro', 'amex', 'american-?express', 'paypal', 'stripe', 'klarna', 'moneos', 'payment', 'cards?-?accepted',
    'facebook', 'instagram', 'twitter', 'tiktok', 'whatsapp', 'youtube', 'trustpilot', 'tripadvisor', 'yelp',
    'hygiene', 'fhrs', 'food-?standards', 'scores-?on-?the-?doors',
  ]
    // "just-eat", "just_eat", "just eat" and "justeat" alike
    .map((word) => word.replaceAll('-?', '[-_ ]?'))
    .join('|'),
  'i',
);
const HEADER = 'header, [role="banner"], [class*="header" i], [id*="header" i], nav, [class*="navbar" i]';
const FOOTER = 'footer, [role="contentinfo"], [class*="footer" i], [id*="footer" i]';
const MARKED_AS_LOGO = [
  'img[class*="logo" i]',
  'img[id*="logo" i]',
  'img[alt*="logo" i]',
  'img[src*="logo" i]',
  '[class*="logo" i] img',
  '[id*="logo" i] img',
  '[class*="brand" i] img',
  'a[rel~="home"] img',
].join(', ');

/** The largest image a srcset offers ("a.png 1x, b.png 2x" or "a.png 300w, b.png 600w"). */
function largestInSrcset(srcset: string): string | undefined {
  let best: { url: string; size: number } | undefined;
  for (const entry of srcset.split(/,\s+/)) {
    const [url, descriptor = '1x'] = entry.trim().split(/\s+/);
    const size = parseFloat(descriptor) * (descriptor.endsWith('x') ? 1000 : 1);
    if (url && Number.isFinite(size) && (!best || size > best.size)) best = { url, size };
  }
  return best?.url;
}

/** The image an <img> really shows: lazy-loading scripts keep it in data-src while src holds a placeholder. */
function imageSource($: CheerioAPI, img: Element): string | undefined {
  const $img = $(img);
  const srcset = $img.attr('srcset') ?? $img.attr('data-srcset');
  const options = [srcset && largestInSrcset(srcset), $img.attr('data-src'), $img.attr('data-lazy-src'), $img.attr('data-original'), $img.attr('src')];
  return options.find((value): value is string => !!value?.trim() && !value.trim().startsWith('data:'))?.trim();
}

function iconSize(sizes: string | undefined): number {
  const m = /(\d+)\s*x\s*(\d+)/i.exec(sizes ?? '');
  return m ? Math.min(Number(m[1]), Number(m[2])) : 0;
}

/**
 * Where a takeaway's homepage shows its logo, best first: the logo it declares for search engines, the logo in its
 * header, then the icons it gives phones. Only images in a format we can keep, on the website's own domain or, for a
 * website on an ordering platform that hosts its clients' logos, on that platform's image hosts.
 */
export function logoCandidates($: CheerioAPI, pageUrl: string, siteDomain: string, platformHosts: readonly string[] = []): LogoCandidate[] {
  const found: LogoCandidate[] = [];
  const onPlatform = (url: URL) => platformHosts.includes(siteDomainOf(url.hostname));
  const resolve = (raw: string): URL | null => {
    try {
      const url = new URL(normaliseUrl(raw.trim(), pageUrl));
      // A platform's bucket read through S3's own address: the same image is on the platform's host
      const bucket = bucketDomainOf(url);
      if (!bucket || !platformHosts.includes(bucket)) return url;
      return new URL(`https://${bucket}${url.pathname.slice(bucket.length + 1)}${url.search}`);
    } catch {
      return null;
    }
  };
  const add = (raw: unknown, method: string) => {
    if (typeof raw !== 'string' || !raw.trim() || raw.trim().startsWith('data:') || found.length >= MAX_CANDIDATES) return;
    const url = resolve(raw);
    if (!url || UNUSABLE_FORMAT.test(url.pathname) || (siteDomainOf(url.hostname) !== siteDomain && !onPlatform(url))) return;
    if (!found.some((c) => c.url === url.toString())) found.push({ url: url.toString(), method });
  };
  // A platform's host carries the platform's own name, which says nothing about whose logo the image is
  const nameOf = (source: string) => {
    const url = resolve(source);
    return url && onPlatform(url) ? url.pathname : source;
  };

  // 1. Structured data: { "@type": "Restaurant", "logo": "..." }, an ImageObject, or a reference to one
  const nodes = jsonLdNodes($);
  const byId = new Map(nodes.filter((n) => typeof n.data['@id'] === 'string').map((n) => [n.data['@id'] as string, n.data]));
  for (const node of nodes) {
    if (!node.types.some((t) => BUSINESS_TYPE.test(t) || ORGANISATION_TYPE.test(t))) continue;
    for (let logo of [node.data.logo].flat()) {
      if (logo && typeof logo === 'object' && typeof logo['@id'] === 'string' && !logo.url && !logo.contentUrl) logo = byId.get(logo['@id']) ?? logo;
      add(logo && typeof logo === 'object' ? (logo.contentUrl ?? logo.url) : logo, 'jsonld:logo');
    }
  }
  // Some declare their logo as the takeaway's picture instead ("image": [".../img/logo.jpg"])
  for (const node of nodes) {
    if (!node.types.some((t) => BUSINESS_TYPE.test(t))) continue;
    for (const image of [node.data.image].flat()) {
      const source = image && typeof image === 'object' ? (image.contentUrl ?? image.url) : image;
      if (typeof source !== 'string') continue;
      const path = resolve(source)?.pathname ?? '';
      if (/logo/i.test(path) && !SOMEONE_ELSES.test(path)) add(source, 'jsonld:image');
    }
  }

  // 2. The logo in the header (or anywhere but the footer), unless it's another company's badge or links elsewhere
  const marked = $(MARKED_AS_LOGO).toArray() as Element[];
  const inHeader = marked.filter((img) => $(img).closest(HEADER).length > 0);
  for (const img of [...inHeader, ...marked.filter((img) => !inHeader.includes(img))]) {
    const $img = $(img);
    if ($img.closest(FOOTER).length) continue;
    const source = imageSource($, img);
    if (!source) continue;
    const described = [nameOf(source), $img.attr('alt'), $img.attr('class'), $img.attr('id'), $img.attr('title')].join(' ');
    if (SOMEONE_ELSES.test(described)) continue;
    const link = $img.closest('a[href]').attr('href');
    if (link) {
      try {
        if (siteDomainOf(new URL(link, pageUrl).hostname) !== siteDomain) continue;
      } catch {
        continue;
      }
    }
    add(source, 'html:header_logo');
    break;
  }

  // 3. The icons a phone shows on its home screen, largest first
  const icons: { href: string; size: number; method: string }[] = [];
  $('link[rel][href]').each((_, el) => {
    const rel = ($(el).attr('rel') ?? '').toLowerCase().split(/\s+/);
    const href = $(el).attr('href')!;
    if (rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed')) {
      // Without sizes it's 180 x 180, what iPhones ask for
      icons.push({ href, size: iconSize($(el).attr('sizes')) || 180, method: 'html:apple_touch_icon' });
    } else if (rel.includes('icon') && iconSize($(el).attr('sizes')) >= 128) {
      icons.push({ href, size: iconSize($(el).attr('sizes')), method: 'html:icon' });
    }
  });
  const tile = $('meta[name="msapplication-TileImage" i]').attr('content');
  if (tile) icons.push({ href: tile, size: 144, method: 'html:icon' });
  const order = (method: string) => (method === 'html:apple_touch_icon' ? 0 : 1);
  icons.sort((a, b) => order(a.method) - order(b.method) || b.size - a.size);
  for (const icon of icons) add(icon.href, icon.method);

  return found;
}
