import type { Metadata } from 'next';
import Link from 'next/link';
import { cache } from 'react';
import BlogCover from '@/components/BlogCover';
import PageHero from '@/components/PageHero';
import { postDate, type PostSummary, SITE_NAME, SITE_URL } from '@/lib/blog';
import { serverApi } from '@/lib/server-api';

type SearchParams = Promise<{ tag?: string; page?: string }>;
interface BlogList {
  items: PostSummary[];
  tags: string[];
  page: number;
  pages: number;
  total: number;
}

const DESCRIPTION = 'Guides for takeaway customers and owners, and news from TruOffers.';

const load = cache((tag?: string, page?: string) => {
  const qs = new URLSearchParams();
  if (tag) qs.set('tag', tag);
  if (page && page !== '1') qs.set('page', page);
  return serverApi<BlogList>(`/blog${qs.size ? `?${qs}` : ''}`);
});

/** /blog with an optional tag and page: each filtered view is its own address. */
function blogPath(tag?: string, page?: number) {
  const qs = new URLSearchParams({ ...(tag ? { tag } : {}), ...(page && page > 1 ? { page: String(page) } : {}) });
  return `/blog${qs.size ? `?${qs}` : ''}`;
}

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const { tag, page } = await searchParams;
  const data = await load(tag, page);
  const pageNo = data?.page ?? 1;
  const title = [tag ? `${tag}: blog posts` : 'Blog: takeaway guides and news', pageNo > 1 ? `page ${pageNo}` : ''].filter(Boolean).join(', ');
  const description = tag ? `${SITE_NAME} blog posts about ${tag.toLowerCase()}. ${DESCRIPTION}` : DESCRIPTION;
  return {
    title,
    description,
    alternates: { canonical: blogPath(tag, pageNo), types: { 'application/rss+xml': [{ url: '/blog/feed.xml', title: `${SITE_NAME} blog` }] } },
    openGraph: { type: 'website', url: `${SITE_URL}${blogPath(tag, pageNo)}`, title, description, siteName: SITE_NAME, locale: 'en_GB' },
    // An unknown tag or a page past the end has nothing to rank
    ...(data && data.items.length === 0 && (tag || pageNo > 1) ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function BlogPage({ searchParams }: { searchParams: SearchParams }) {
  const { tag, page } = await searchParams;
  const data = await load(tag, page);
  const posts = data?.items ?? [];
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Blog',
    name: `${SITE_NAME} blog`,
    description: DESCRIPTION,
    url: `${SITE_URL}/blog`,
    inLanguage: 'en-GB',
    publisher: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
    blogPost: posts.map((p) => ({ '@type': 'BlogPosting', headline: p.title, url: `${SITE_URL}/blog/${p.slug}`, datePublished: p.publishedAt, dateModified: p.updatedAt })),
  };

  return (
    <div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <PageHero title={tag ? `Blog: ${tag}` : 'Blog'} subtitle="Guides for takeaway lovers and owners, and news from TruOffers." />
      <div className="mx-auto max-w-6xl px-5 md:px-10 py-10">
        {data && data.tags.length > 0 && (
          <nav aria-label="Blog topics" className="flex gap-2 flex-wrap mb-8">
            <Link href="/blog" aria-current={!tag ? 'page' : undefined} className={`text-sm font-bold px-4 py-2 rounded-full ${!tag ? 'bg-tint-blue text-primary' : 'bg-card border border-line hover:border-primary'}`}>
              All posts
            </Link>
            {data.tags.map((t) => (
              <Link key={t} href={blogPath(t)} aria-current={tag === t ? 'page' : undefined} className={`text-sm font-bold px-4 py-2 rounded-full ${tag === t ? 'bg-tint-blue text-primary' : 'bg-card border border-line hover:border-primary'}`}>
                {t}
              </Link>
            ))}
          </nav>
        )}
        {posts.length === 0 ? (
          <div className="bg-surface rounded-3xl p-10 text-center text-muted font-semibold">
            {tag ? (
              <>
                No posts about {tag} yet. <Link href="/blog" className="text-primary font-bold">See all posts</Link>
              </>
            ) : (
              'No posts yet. Check back soon.'
            )}
          </div>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
            {posts.map((post, i) => (
              <article key={post._id} className="group relative bg-card border border-line rounded-3xl overflow-hidden hover:shadow-lg transition-shadow flex flex-col">
                <BlogCover url={post.coverUrl} title={post.title} label={post.tags[0]} priority={i === 0 && (data?.page ?? 1) === 1} />
                <div className="p-6 flex flex-col gap-2 flex-1">
                  {post.tags[0] && <span className="text-[11px] font-extrabold uppercase text-primary">{post.tags[0]}</span>}
                  <h2 className="font-display text-xl font-extrabold leading-snug group-hover:text-primary">
                    {/* The whole card is the link (stretched), with the title as its name */}
                    <Link href={`/blog/${post.slug}`} className="after:absolute after:inset-0">
                      {post.title}
                    </Link>
                  </h2>
                  <p className="text-sm font-semibold text-muted flex-1">{post.excerpt}</p>
                  <time dateTime={post.publishedAt} className="text-[12.5px] font-bold text-muted mt-2">
                    {postDate(post.publishedAt)}
                  </time>
                </div>
              </article>
            ))}
          </div>
        )}
        {data && data.pages > 1 && (
          <nav aria-label="Pages" className="flex justify-center items-center gap-3 mt-10">
            {data.page > 1 && (
              <Link rel="prev" className="text-sm font-bold border border-line rounded-full px-4 py-2" href={blogPath(tag, data.page - 1)}>
                ← Newer
              </Link>
            )}
            <span className="text-sm font-bold text-muted">
              Page {data.page} of {data.pages}
            </span>
            {data.page < data.pages && (
              <Link rel="next" className="text-sm font-bold border border-line rounded-full px-4 py-2" href={blogPath(tag, data.page + 1)}>
                Older →
              </Link>
            )}
          </nav>
        )}
        <p className="text-center mt-10 text-sm font-bold text-muted">
          <a href="/blog/feed.xml" className="hover:text-primary">
            Follow the blog by RSS
          </a>
        </p>
      </div>
    </div>
  );
}
