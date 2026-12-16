import { absoluteUrl, type PostSummary, SITE_NAME, SITE_URL } from '@/lib/blog';
import { serverApi } from '@/lib/server-api';

// Built per request (cached 10 minutes by the header below), never frozen at build time without the API
export const dynamic = 'force-dynamic';

const escape =(s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/** RSS 2.0 for the newest 50 posts: feed readers, and search engines that discover new posts from feeds. */
export async function GET() {
  const posts = ((await serverApi<PostSummary[]>('/blog/feed/all')) ?? []).slice(0, 50);
  const items = posts
    .map((p) => {
      const url = `${SITE_URL}/blog/${p.slug}`;
      const cover = absoluteUrl(p.coverUrl);
      return [
        '<item>',
        `<title>${escape(p.title)}</title>`,
        `<link>${url}</link>`,
        `<guid isPermaLink="true">${url}</guid>`,
        `<pubDate>${new Date(p.publishedAt).toUTCString()}</pubDate>`,
        p.excerpt ? `<description>${escape(p.excerpt)}</description>` : '',
        p.authorName ? `<dc:creator>${escape(p.authorName)}</dc:creator>` : '',
        ...p.tags.map((t) => `<category>${escape(t)}</category>`),
        cover ? `<enclosure url="${escape(cover)}" type="image/${/\.png$/i.test(cover) ? 'png' : /\.webp$/i.test(cover) ? 'webp' : 'jpeg'}" length="0"/>` : '',
        '</item>',
      ]
        .filter(Boolean)
        .join('');
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel>
<title>${SITE_NAME} blog</title>
<link>${SITE_URL}/blog</link>
<description>Guides for takeaway customers and owners, and news from ${SITE_NAME}.</description>
<language>en-gb</language>
<atom:link href="${SITE_URL}/blog/feed.xml" rel="self" type="application/rss+xml"/>
${posts[0] ? `<lastBuildDate>${new Date(posts[0].publishedAt).toUTCString()}</lastBuildDate>` : ''}
${items}
</channel>
</rss>`;

  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 'public, max-age=600' } });
}
