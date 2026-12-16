// Blog posts: shared types, the body markup parser (BlogBody renders it, the admin editor checks it) and URL helpers.

export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://truoffers.co.uk';
export const SITE_NAME = 'TruOffers';

export interface PostSummary {
  _id: string;
  slug: string;
  title: string;
  excerpt: string;
  coverUrl?: string;
  coverAlt?: string;
  tags: string[];
  publishedAt: string;
  updatedAt: string;
  authorName?: string;
  seoTitle?: string;
  seoDescription?: string;
}

export interface Post extends PostSummary {
  body: string;
}

/** An uploaded image (/api/files/...) as a full URL, for Open Graph, structured data and RSS. */
export function absoluteUrl(path: string | undefined): string | undefined {
  if (!path) return undefined;
  return path.startsWith('/') ? `${SITE_URL}${path}` : path;
}

/** The share image: the cover, or the branded card made for posts without one (app/blog/[slug]/card.png). */
export function shareImage(post: Pick<PostSummary, 'slug' | 'coverUrl'>): string {
  return absoluteUrl(post.coverUrl) ?? `${SITE_URL}/blog/${post.slug}/card.png`;
}

export const postDate = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' });

// ---- Body markup -------------------------------------------------------------------------------------
//
// Plain text, never HTML. Blocks are separated by a blank line:
//   ## Heading            ### Sub-heading
//   - list item           1. numbered item          > quote
// Inside text: **bold** and [link text](/offers) or [link text](https://example.com).

export type Inline = { kind: 'text'; text: string } | { kind: 'bold'; text: string } | { kind: 'link'; text: string; href: string };
export type Block =
  | { kind: 'h2'; text: string; id: string }
  | { kind: 'h3'; text: string; id: string }
  | { kind: 'p'; content: Inline[] }
  | { kind: 'quote'; content: Inline[] }
  | { kind: 'ul'; items: Inline[][] }
  | { kind: 'ol'; items: Inline[][] };

// Site paths, web pages, email and anchors only: anything else (javascript:, data:) stays as text
const SAFE_HREF = /^(https?:\/\/[^\s]+|\/(?!\/)[^\s]*|mailto:[^\s]+|#[\w-]+)$/i;
const INLINE = /\*\*(.+?)\*\*|\[([^\]\n]+)\]\(([^)\s]+)\)/g;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    const index = m.index ?? 0;
    if (m[1] === undefined && !SAFE_HREF.test(m[3])) continue;
    if (index > last) out.push({ kind: 'text', text: text.slice(last, index) });
    out.push(m[1] !== undefined ? { kind: 'bold', text: m[1] } : { kind: 'link', text: m[2], href: m[3] });
    last = index + m[0].length;
  }
  if (last < text.length) out.push({ kind: 'text', text: text.slice(last) });
  return out;
}

export function headingId(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[’']/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'section'
  );
}

export function parseBody(body: string): Block[] {
  const used = new Map<string, number>();
  const uniqueId = (text: string) => {
    const id = headingId(text);
    const n = (used.get(id) ?? 0) + 1;
    used.set(id, n);
    return n === 1 ? id : `${id}-${n}`;
  };
  return body
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((block): Block => {
      if (block.startsWith('### ')) return { kind: 'h3', text: block.slice(4).trim(), id: uniqueId(block.slice(4)) };
      if (block.startsWith('## ')) return { kind: 'h2', text: block.slice(3).trim(), id: uniqueId(block.slice(3)) };
      const lines = block.split('\n');
      if (lines.every((l) => l.startsWith('- '))) return { kind: 'ul', items: lines.map((l) => parseInline(l.slice(2))) };
      if (lines.every((l) => /^\d+[.)] /.test(l))) return { kind: 'ol', items: lines.map((l) => parseInline(l.replace(/^\d+[.)] /, ''))) };
      if (lines.every((l) => l.startsWith('>'))) return { kind: 'quote', content: parseInline(lines.map((l) => l.replace(/^> ?/, '')).join('\n')) };
      return { kind: 'p', content: parseInline(block) };
    });
}

const inlineText = (parts: Inline[]) => parts.map((p) => p.text).join('');

/** Numbers the editor's SEO checks and the post page (reading time, word count) use. */
export function bodyStats(body: string) {
  const blocks = parseBody(body);
  const text: string[] = [];
  let headings = 0;
  const links: string[] = [];
  for (const b of blocks) {
    if (b.kind === 'h2' || b.kind === 'h3') {
      headings++;
      text.push(b.text);
      continue;
    }
    const groups = b.kind === 'ul' || b.kind === 'ol' ? b.items : [b.content];
    for (const g of groups) {
      text.push(inlineText(g));
      for (const p of g) if (p.kind === 'link') links.push(p.href);
    }
  }
  const words = text.join(' ').split(/\s+/).filter(Boolean).length;
  return {
    words,
    readingMinutes: Math.max(1, Math.round(words / 220)),
    headings,
    internalLinks: links.filter((h) => h.startsWith('/') || h.startsWith(SITE_URL)).length,
    externalLinks: links.filter((h) => /^https?:/i.test(h) && !h.startsWith(SITE_URL)).length,
    toc: blocks.flatMap((b) => (b.kind === 'h2' ? [{ id: b.id, text: b.text }] : [])),
  };
}
