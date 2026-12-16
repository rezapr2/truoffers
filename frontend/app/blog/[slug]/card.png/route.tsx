import { ImageResponse } from 'next/og';
import type { Post } from '@/lib/blog';
import { serverApi } from '@/lib/server-api';

/**
 * The 1200×630 share image for a post without a cover (lib/blog.ts shareImage): its title and tag on the brand
 * green, so links shared on social media and in chats still show a proper card.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await serverApi<{ post: Post } | { redirect: string }>(`/blog/${encodeURIComponent(slug)}`);
  if (!data || !('post' in data)) return new Response('Not found', { status: 404 });
  const { post } = data;
  const title = post.title.length > 110 ? `${post.title.slice(0, 107)}…` : post.title;

  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '64px 72px', background: '#10462F', color: '#FFFFFF' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
          <svg width="64" height="64" viewBox="0 0 32 32">
            <rect width="32" height="32" rx="10" fill="#C9E3A5" />
            <circle cx="11" cy="11" r="3" fill="#10462F" />
            <circle cx="21" cy="21" r="3" fill="#10462F" />
            <path d="M21 9 11 23" stroke="#10462F" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
          <span style={{ fontSize: 34, fontWeight: 700, color: '#C9E3A5' }}>TruOffers blog</span>
        </div>
        <div style={{ display: 'flex', fontSize: title.length > 60 ? 60 : 72, fontWeight: 700, lineHeight: 1.1, letterSpacing: -1 }}>{title}</div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 28, color: '#E8F3D9' }}>
          <span>{post.tags[0] ?? 'Guides and news'}</span>
          <span style={{ background: '#F3C141', color: '#0A3222', padding: '10px 24px', borderRadius: 999, fontWeight: 700 }}>truoffers.co.uk</span>
        </div>
      </div>
    ),
    { width: 1200, height: 630, headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' } },
  );
}
