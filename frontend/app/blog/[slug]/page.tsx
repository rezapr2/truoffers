import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { cache } from 'react';
import BlogBody from '@/components/BlogBody';
import BlogCover from '@/components/BlogCover';
import { bodyStats, type Post, postDate, type PostSummary, shareImage, SITE_NAME, SITE_URL } from '@/lib/blog';
import { serverApi } from '@/lib/server-api';

type Loaded = { post: Post; related: PostSummary[] } | { redirect: string };

// generateMetadata and the page share one request
const load = cache((slug: string) => serverApi<Loaded>(`/blog/${encodeURIComponent(slug)}`));

/** The post, following a renamed post's old address to its new one (308, so links and rankings carry over). */
async function loadPost(slug: string) {
  const data = await load(slug);
  if (data && 'redirect' in data) permanentRedirect(`/blog/${data.redirect}`);
  return data;
}

// A day's grace, so fixing a typo just after publishing doesn't show "Updated"
const wasUpdated = (post: Post) => new Date(post.updatedAt).getTime() - new Date(post.publishedAt).getTime() > 24 * 3600_000;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const data = await loadPost((await params).slug);
  if (!data) return { title: 'Blog', robots: { index: false } };
  const { post } = data;
  const title = post.seoTitle || post.title;
  const description = post.seoDescription || post.excerpt || undefined;
  const url = `${SITE_URL}/blog/${post.slug}`;
  const image = { url: shareImage(post), alt: post.coverUrl ? post.coverAlt || post.title : post.title, ...(post.coverUrl ? {} : { width: 1200, height: 630 }) };
  return {
    title,
    description,
    ...(post.authorName ? { authors: [{ name: post.authorName }] } : {}),
    keywords: post.tags.length ? post.tags : undefined,
    alternates: { canonical: `/blog/${post.slug}`, types: { 'application/rss+xml': [{ url: '/blog/feed.xml', title: `${SITE_NAME} blog` }] } },
    openGraph: {
      type: 'article',
      url,
      title,
      description,
      siteName: SITE_NAME,
      locale: 'en_GB',
      publishedTime: post.publishedAt,
      modifiedTime: post.updatedAt,
      ...(post.authorName ? { authors: [post.authorName] } : {}),
      section: post.tags[0],
      tags: post.tags,
      images: [image],
    },
    twitter: { card: 'summary_large_image', title, description, images: [image.url] },
  };
}

export default async function BlogPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const data = await loadPost((await params).slug);
  if (!data) notFound();
  const { post, related } = data;
  const stats = bodyStats(post.body);
  const url = `${SITE_URL}/blog/${post.slug}`;
  const updated = wasUpdated(post);
  const byTeam = !post.authorName || /truoffers/i.test(post.authorName);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BlogPosting',
        '@id': `${url}#article`,
        headline: post.title.slice(0, 110),
        description: post.seoDescription || post.excerpt,
        image: [shareImage(post)],
        datePublished: post.publishedAt,
        dateModified: post.updatedAt,
        author: byTeam ? { '@type': 'Organization', name: post.authorName || `${SITE_NAME} team`, url: SITE_URL } : { '@type': 'Person', name: post.authorName },
        publisher: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL, logo: { '@type': 'ImageObject', url: `${SITE_URL}/icon-512.png` } },
        mainEntityOfPage: { '@type': 'WebPage', '@id': url },
        url,
        inLanguage: 'en-GB',
        wordCount: stats.words,
        timeRequired: `PT${stats.readingMinutes}M`,
        ...(post.tags.length ? { keywords: post.tags.join(', '), articleSection: post.tags[0] } : {}),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
          { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE_URL}/blog` },
          { '@type': 'ListItem', position: 3, name: post.title, item: url },
        ],
      },
    ],
  };

  return (
    <article className="mx-auto max-w-3xl px-5 md:px-10 py-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <nav aria-label="Breadcrumb" className="text-sm font-bold text-muted">
        <ol className="flex flex-wrap items-center gap-1.5">
          <li>
            <Link href="/" className="hover:text-primary">
              Home
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li>
            <Link href="/blog" className="hover:text-primary">
              Blog
            </Link>
          </li>
          {post.tags[0] && (
            <>
              <li aria-hidden="true">/</li>
              <li>
                <Link href={`/blog?tag=${encodeURIComponent(post.tags[0])}`} className="hover:text-primary">
                  {post.tags[0]}
                </Link>
              </li>
            </>
          )}
        </ol>
      </nav>

      <header className="mt-6 mb-8">
        <h1 className="font-display text-3xl md:text-[42px] font-extrabold tracking-tight leading-[1.1] mb-4">{post.title}</h1>
        <div className="text-sm font-bold text-muted flex flex-wrap gap-x-2 gap-y-1">
          {post.authorName && (
            <>
              <span>By {post.authorName}</span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <time dateTime={post.publishedAt}>{postDate(post.publishedAt)}</time>
          {updated && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                Updated <time dateTime={post.updatedAt}>{postDate(post.updatedAt)}</time>
              </span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span>{stats.readingMinutes} min read</span>
        </div>
      </header>

      <figure className="rounded-3xl overflow-hidden mb-8">
        <BlogCover
          url={post.coverUrl}
          alt={post.coverAlt || ''}
          title={post.title}
          label={post.tags[0]}
          className="aspect-[21/9]"
          sizes="(min-width: 768px) 768px, 100vw"
          priority
        />
      </figure>

      {post.excerpt && <p className="text-lg font-semibold text-ink leading-relaxed mb-6">{post.excerpt}</p>}

      {stats.toc.length >= 3 && (
        <nav aria-labelledby="toc-heading" className="bg-surface rounded-2xl p-5 mb-8">
          <h2 id="toc-heading" className="text-sm font-extrabold uppercase tracking-wide text-muted mb-3">
            In this post
          </h2>
          <ol className="flex flex-col gap-1.5 list-decimal pl-5 text-[15px] font-bold">
            {stats.toc.map((h) => (
              <li key={h.id}>
                <a href={`#${h.id}`} className="hover:text-primary">
                  {h.text}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      )}

      <BlogBody body={post.body} />

      {post.tags.length > 0 && (
        <div className="flex gap-2 flex-wrap mt-10">
          {post.tags.map((t) => (
            <Link key={t} href={`/blog?tag=${encodeURIComponent(t)}`} className="text-[13px] font-bold px-3 py-1.5 rounded-full bg-card border border-line hover:border-primary">
              {t}
            </Link>
          ))}
        </div>
      )}

      <aside className="mt-10 bg-brand-deep hero-pattern text-white rounded-3xl p-7 flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="flex-1">
          <p className="font-display text-xl font-extrabold">Hungry now?</p>
          <p className="text-[14.5px] text-leaf-soft/85 mt-1">See every live takeaway offer near you, from takeaways you can order from direct.</p>
        </div>
        <Link href="/offers" className="bg-sun text-brand-deeper font-extrabold px-5 py-3 rounded-2xl text-center hover:opacity-90">
          Find offers near me
        </Link>
      </aside>

      {related.length > 0 && (
        <section aria-labelledby="related-heading" className="mt-14 border-t border-line pt-8">
          <h2 id="related-heading" className="font-display text-xl font-extrabold mb-5">
            More to read
          </h2>
          <div className="grid sm:grid-cols-3 gap-4">
            {related.map((r) => (
              <Link key={r._id} href={`/blog/${r.slug}`} className="group bg-card border border-line rounded-2xl overflow-hidden hover:shadow-lg transition-shadow flex flex-col">
                <BlogCover url={r.coverUrl} title={r.title} label={r.tags[0]} sizes="(min-width: 640px) 240px, 100vw" />
                <div className="p-4 flex flex-col gap-1">
                  <h3 className="font-extrabold leading-snug group-hover:text-primary">{r.title}</h3>
                  <time dateTime={r.publishedAt} className="text-[12.5px] font-bold text-muted">
                    {postDate(r.publishedAt)}
                  </time>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </article>
  );
}
