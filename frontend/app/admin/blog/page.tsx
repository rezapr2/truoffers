'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import BlogBody from '@/components/BlogBody';
import BlogCover from '@/components/BlogCover';
import { btn, Drawer, EmptyState, Feedback, Field, inputClass, Spinner, Tabs, Tag } from '@/components/ui';
import { PlusIcon, UploadIcon } from '@/components/icons';
import { api, upload } from '@/lib/api';
import { bodyStats, SITE_NAME, SITE_URL } from '@/lib/blog';
import { date, dateTime } from '@/lib/format';
import { useAction, useApi, useDebounced } from '@/lib/hooks';
import { AdminPage, ListToolbar, qs, RequireCapability, Table, Td, Th } from '../_components/admin-ui';

interface Post {
  _id: string;
  slug: string;
  title: string;
  excerpt: string;
  body: string;
  coverUrl?: string;
  coverAlt?: string;
  tags: string[];
  status: 'draft' | 'published';
  publishedAt?: string;
  updatedAt: string;
  authorName?: string;
  seoTitle?: string;
  seoDescription?: string;
}

type Form = Pick<Post, 'title' | 'slug' | 'excerpt' | 'body' | 'status'> & {
  coverUrl: string;
  coverAlt: string;
  seoTitle: string;
  seoDescription: string;
  tags: string;
  // datetime-local value, in the browser's time zone; empty = when it's published
  publishedAt: string;
};

const EMPTY: Form = { title: '', slug: '', excerpt: '', body: '', coverUrl: '', coverAlt: '', status: 'draft', seoTitle: '', seoDescription: '', tags: '', publishedAt: '' };
const TABS = [
  { value: '', label: 'All' },
  { value: 'published', label: 'Published' },
  { value: 'draft', label: 'Drafts' },
] as const;

const toLocalInput = (iso?: string) => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '');
// What the API will make of an empty address (backend slugify, strict)
const previewSlug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
const isScheduled = (p: { status: string; publishedAt?: string }) => p.status === 'published' && !!p.publishedAt && new Date(p.publishedAt).getTime() > Date.now();

// ---- SEO checks ------------------------------------------------------------------------------------

type Check = { ok: 'good' | 'warn' | 'bad'; label: string; tip?: string };

function seoChecks(p: { title: string; slug: string; excerpt: string; body: string; coverUrl?: string; coverAlt?: string; tags: string[]; seoTitle?: string; seoDescription?: string }): Check[] {
  const shownTitle = `${p.seoTitle || p.title} | ${SITE_NAME}`;
  const description = p.seoDescription || p.excerpt;
  const slug = p.slug || previewSlug(p.title);
  const stats = bodyStats(p.body);
  return [
    shownTitle.length <= 60 && (p.seoTitle || p.title).length >= 20
      ? { ok: 'good', label: `Search title is ${shownTitle.length} characters` }
      : (p.seoTitle || p.title).length < 20
        ? { ok: 'warn', label: 'Search title is short', tip: 'Aim for 20–48 characters that say what the post answers, e.g. “Best curry deals in Manchester”.' }
        : { ok: shownTitle.length <= 70 ? 'warn' : 'bad', label: `Search title is ${shownTitle.length} characters`, tip: 'Google cuts titles at about 60 characters including “| TruOffers”. Set a shorter search title.' },
    !description
      ? { ok: 'bad', label: 'No description', tip: 'Write a summary or a search description: it’s the text under the title in Google.' }
      : description.length < 70
        ? { ok: 'warn', label: `Description is ${description.length} characters`, tip: 'Aim for 70–160 characters.' }
        : description.length > 160
          ? { ok: 'warn', label: `Description is ${description.length} characters`, tip: 'Google cuts it at about 160 characters. Set a shorter search description.' }
          : { ok: 'good', label: `Description is ${description.length} characters` },
    slug.length <= 60 && slug.split('-').length <= 8
      ? { ok: 'good', label: 'Short, readable address' }
      : { ok: 'warn', label: 'Long address', tip: 'Keep it to the key words, e.g. /blog/manchester-curry-deals.' },
    stats.words >= 600
      ? { ok: 'good', label: `${stats.words} words` }
      : { ok: stats.words >= 300 ? 'warn' : 'bad', label: `${stats.words} words`, tip: 'Posts that rank usually answer the question fully: aim for 600+ words.' },
    stats.headings >= 2
      ? { ok: 'good', label: `${stats.headings} headings` }
      : { ok: 'warn', label: stats.headings ? '1 heading' : 'No headings', tip: 'Break the post up with “## ” headings: they help readers scan and search engines understand it.' },
    stats.internalLinks >= 1
      ? { ok: 'good', label: `${stats.internalLinks} link${stats.internalLinks === 1 ? '' : 's'} to TruOffers pages` }
      : { ok: 'warn', label: 'No links to TruOffers pages', tip: 'Link to /offers, a takeaway or another post, e.g. [see offers near you](/offers).' },
    !p.coverUrl
      ? { ok: 'warn', label: 'No cover image', tip: 'Shares show a branded card instead. A real photo gets more clicks.' }
      : p.coverAlt
        ? { ok: 'good', label: 'Cover image with alt text' }
        : { ok: 'warn', label: 'Cover image has no alt text', tip: 'Describe the picture for screen readers and image search.' },
    p.tags.length ? { ok: 'good', label: `${p.tags.length} tag${p.tags.length === 1 ? '' : 's'}` } : { ok: 'warn', label: 'No tags', tip: 'Tags group posts into topic pages that can rank too.' },
  ];
}

const score = (checks: Check[]) => checks.filter((c) => c.ok === 'good').length;

function SeoPanel({ form, tags }: { form: Form; tags: string[] }) {
  const checks = seoChecks({ ...form, tags });
  const title = `${form.seoTitle || form.title || 'Your post title'} | ${SITE_NAME}`;
  const description = form.seoDescription || form.excerpt || 'Add a summary: it shows here, under the title.';
  const host = SITE_URL.replace(/^https?:\/\//, '');
  return (
    <section className="flex flex-col gap-4 border border-line rounded-2xl p-4">
      <div className="flex items-center justify-between">
        <h3 className="font-extrabold">Search and sharing</h3>
        <Tag tone={score(checks) >= 7 ? 'good' : score(checks) >= 5 ? 'warn' : 'bad'}>
          SEO {score(checks)}/{checks.length}
        </Tag>
      </div>
      <div className="bg-white text-[#202124] rounded-xl p-4 border border-line" aria-label="Google search result preview">
        <div className="text-[12px] text-[#4d5156] truncate">
          {host} › blog › {form.slug || previewSlug(form.title) || '…'}
        </div>
        <div className="text-[18px] leading-snug text-[#1a0dab] truncate">{title.length > 62 ? `${title.slice(0, 60)}…` : title}</div>
        <div className="text-[13px] leading-snug text-[#4d5156] line-clamp-2">{description.length > 160 ? `${description.slice(0, 157)}…` : description}</div>
      </div>
      <ul className="flex flex-col gap-2">
        {checks.map((c) => (
          <li key={c.label} className="flex gap-2.5 text-[13.5px]">
            <span aria-hidden="true" className={`mt-0.5 w-4 h-4 rounded-full flex-none ${c.ok === 'good' ? 'bg-verified' : c.ok === 'warn' ? 'bg-sun' : 'bg-danger'}`} />
            <span>
              <span className="font-bold">{c.label}</span>
              {c.ok !== 'good' && c.tip && <span className="text-muted"> · {c.tip}</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---- Editor ----------------------------------------------------------------------------------------

function Editor({ post, onClose, onSaved }: { post: Post | null; onClose: () => void; onSaved: (message: string) => void }) {
  const [initial] = useState<Form>(() =>
    post
      ? {
          ...post,
          tags: post.tags.join(', '),
          seoTitle: post.seoTitle ?? '',
          seoDescription: post.seoDescription ?? '',
          coverUrl: post.coverUrl ?? '',
          coverAlt: post.coverAlt ?? '',
          publishedAt: toLocalInput(post.publishedAt),
        }
      : EMPTY,
  );
  const [form, setForm] = useState<Form>(initial);
  const [view, setView] = useState<'write' | 'preview'>('write');
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const action = useAction();
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));
  const tags = form.tags.split(',').map((t) => t.trim()).filter(Boolean);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  // When the editor opened: enough precision to tell a scheduled date from a past one
  const [now] = useState(() => Date.now());
  const future = !!form.publishedAt && new Date(form.publishedAt).getTime() > now;
  const renamed = !!post?.publishedAt && !!form.slug && previewSlug(form.slug) !== post.slug;

  const close = () => {
    if (dirty && !window.confirm('Close without saving your changes?')) return;
    onClose();
  };

  const save = async (status?: 'draft' | 'published') => {
    const next = status ?? form.status;
    const body = {
      ...form,
      status: next,
      tags,
      slug: form.slug || undefined,
      publishedAt: form.publishedAt ? new Date(form.publishedAt).toISOString() : null,
    };
    const r = await action.run('save', () => (post ? api(`/admin/blog/${post._id}`, { method: 'PATCH', body: JSON.stringify(body) }) : api('/admin/blog', { method: 'POST', body: JSON.stringify(body) })));
    if (r !== undefined) onSaved(next === 'draft' ? 'Draft saved' : future ? `Scheduled for ${dateTime(new Date(form.publishedAt))}` : 'Published');
  };

  const remove = async () => {
    if (!post || !window.confirm(`Delete “${post.title}”? This can’t be undone, and its address will stop working.`)) return;
    const r = await action.run('delete', () => api(`/admin/blog/${post._id}`, { method: 'DELETE' }));
    if (r !== undefined) onSaved('Deleted');
  };

  const uploadCover = async (file: File | undefined) => {
    if (!file) return;
    const r = await action.run('cover', () => upload<{ url: string }>('/uploads/image', file));
    if (r) set({ coverUrl: r.url });
  };

  /** Wraps the selection (or a placeholder) in markup and selects the text inside. */
  const insert = (before: string, after: string, placeholder: string, block = false) => {
    const el = bodyRef.current;
    if (!el) return;
    const { selectionStart: s, selectionEnd: e, value } = el;
    const lead = block && s > 0 && !value.slice(0, s).endsWith('\n\n') ? (value.slice(0, s).endsWith('\n') ? '\n' : '\n\n') : '';
    const selected = value.slice(s, e) || placeholder;
    const open = lead + before;
    set({ body: value.slice(0, s) + open + selected + after + value.slice(e) });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(s + open.length, s + open.length + selected.length);
    });
  };

  const publishLabel = future ? 'Schedule' : 'Publish';
  const live = post?.status === 'published' && !isScheduled(post);

  return (
    <Drawer
      open
      onClose={close}
      title={post ? 'Edit post' : 'New post'}
      subtitle={
        live ? (
          <Link href={`/blog/${post.slug}`} target="_blank" className="text-primary font-bold">
            View on the site ↗
          </Link>
        ) : post && isScheduled(post) ? (
          `Scheduled for ${dateTime(post.publishedAt)}.`
        ) : (
          'Drafts are only visible here.'
        )
      }
      footer={
        <>
          {form.status === 'published' ? (
            <>
              <button className={btn.primary} disabled={!form.title || !!action.busy} onClick={() => save()}>
                {future ? 'Save and schedule' : 'Save'}
              </button>
              <button className={btn.secondary} disabled={!!action.busy} onClick={() => save('draft')}>
                Unpublish
              </button>
            </>
          ) : (
            <>
              <button className={btn.primary} disabled={!form.title || !!action.busy} onClick={() => save('published')}>
                {publishLabel}
              </button>
              <button className={btn.secondary} disabled={!form.title || !!action.busy} onClick={() => save('draft')}>
                Save draft
              </button>
            </>
          )}
          {post && (
            <button className={`${btn.danger} ml-auto`} disabled={!!action.busy} onClick={remove}>
              Delete
            </button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Feedback error={action.error} />
        <Field label="Title" required hint="The page’s heading. Say what the post answers, using the words people search for.">
          <input className={inputClass} maxLength={160} value={form.title} onChange={(e) => set({ title: e.target.value })} />
        </Field>
        <Field
          label="Address"
          hint={
            renamed ? (
              <span className="text-[#7a5408] font-bold">The old address /blog/{post?.slug} will redirect here, so existing links keep working.</span>
            ) : (
              `/blog/${form.slug ? previewSlug(form.slug) : previewSlug(form.title) || 'from-the-title'}`
            )
          }
        >
          <input className={inputClass} value={form.slug} onChange={(e) => set({ slug: e.target.value })} placeholder={post ? post.slug : 'Leave empty to use the title'} />
        </Field>
        <Field label="Summary" hint={`Shown under the title, on the blog page and in search results. ${form.excerpt.length}/400`}>
          <textarea className={inputClass} rows={2} value={form.excerpt} onChange={(e) => set({ excerpt: e.target.value })} maxLength={400} />
        </Field>
        <Field label="Cover image">
          <div className="flex flex-col gap-3">
            <div className="rounded-2xl overflow-hidden max-w-sm">
              <BlogCover url={form.coverUrl || undefined} alt={form.coverAlt} title={form.title || 'Your post'} label={tags[0]} />
            </div>
            <div className="flex gap-2 flex-wrap">
              <label className={`${btn.small} cursor-pointer`}>
                <UploadIcon className="w-4 h-4" /> {form.coverUrl ? 'Replace' : 'Upload'} image
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => uploadCover(e.target.files?.[0])} />
              </label>
              {form.coverUrl && (
                <button type="button" className={btn.small} onClick={() => set({ coverUrl: '', coverAlt: '' })}>
                  Remove
                </button>
              )}
            </div>
            <span className="text-[12.5px] text-muted">At least 1200×630 pixels looks best when the post is shared.</span>
          </div>
        </Field>
        {form.coverUrl && (
          <Field label="Cover description (alt text)" hint="What the picture shows, e.g. “Chicken tikka masala with naan on a wooden table”.">
            <input className={inputClass} maxLength={160} value={form.coverAlt} onChange={(e) => set({ coverAlt: e.target.value })} />
          </Field>
        )}

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className="text-sm font-extrabold">Body</span>
            <div className="flex gap-1 bg-surface rounded-xl p-1" role="tablist">
              {(['write', 'preview'] as const).map((v) => (
                <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)} className={`text-[12.5px] font-bold px-3 py-1 rounded-lg cursor-pointer ${view === v ? 'bg-card shadow-sm' : 'text-muted'}`}>
                  {v === 'write' ? 'Write' : 'Preview'}
                </button>
              ))}
            </div>
          </div>
          {view === 'write' ? (
            <>
              <div className="flex gap-1.5 flex-wrap">
                <button type="button" className={btn.small} onClick={() => insert('## ', '\n\n', 'Heading', true)}>
                  Heading
                </button>
                <button type="button" className={btn.small} onClick={() => insert('### ', '\n\n', 'Sub-heading', true)}>
                  Sub-heading
                </button>
                <button type="button" className={btn.small} onClick={() => insert('**', '**', 'bold text')}>
                  <strong>B</strong>
                </button>
                <button type="button" className={btn.small} onClick={() => insert('[', '](/offers)', 'link text')}>
                  Link
                </button>
                <button type="button" className={btn.small} onClick={() => insert('- ', '\n- Second item\n\n', 'First item', true)}>
                  List
                </button>
                <button type="button" className={btn.small} onClick={() => insert('> ', '\n\n', 'Quote', true)}>
                  Quote
                </button>
              </div>
              <textarea ref={bodyRef} className={`${inputClass} font-mono text-sm`} rows={18} value={form.body} onChange={(e) => set({ body: e.target.value })} aria-label="Body" />
              <span className="text-[12.5px] text-muted leading-snug">
                A blank line starts a new paragraph. <code>## </code> heading, <code>### </code> sub-heading, <code>- </code> list item, <code>1. </code> numbered item, <code>&gt; </code> quote, <code>**bold**</code>,{' '}
                <code>[text](/offers)</code> link. {bodyStats(form.body).words} words.
              </span>
            </>
          ) : (
            <div className="border border-line rounded-2xl p-5 min-h-[200px]">{form.body.trim() ? <BlogBody body={form.body} /> : <p className="text-muted">Nothing written yet.</p>}</div>
          )}
        </div>

        <Field label="Tags" hint="Comma separated, e.g. City guides, For owners. The first is the post’s topic.">
          <input className={inputClass} value={form.tags} onChange={(e) => set({ tags: e.target.value })} />
        </Field>
        <Field label="Publish date" hint={future ? 'In the future: the post goes live then, by itself.' : 'Leave empty to publish now. A future date schedules the post.'}>
          <div className="flex gap-2">
            <input type="datetime-local" className={inputClass} value={form.publishedAt} onChange={(e) => set({ publishedAt: e.target.value })} />
            {form.publishedAt && (
              <button type="button" className={btn.small} onClick={() => set({ publishedAt: '' })}>
                Clear
              </button>
            )}
          </div>
        </Field>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Search title" hint={`${form.seoTitle.length}/70. Empty = the title.`}>
            <input className={inputClass} maxLength={70} value={form.seoTitle} onChange={(e) => set({ seoTitle: e.target.value })} />
          </Field>
          <Field label="Search description" hint={`${form.seoDescription.length}/170. Empty = the summary.`}>
            <textarea className={inputClass} rows={2} maxLength={170} value={form.seoDescription} onChange={(e) => set({ seoDescription: e.target.value })} />
          </Field>
        </div>
        <SeoPanel form={form} tags={tags} />
      </div>
    </Drawer>
  );
}

// ---- List ------------------------------------------------------------------------------------------

function BlogAdmin() {
  const [status, setStatus] = useState<'' | 'published' | 'draft'>('');
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const { data, error, reload } = useApi<Post[]>(`/admin/blog${qs({ status, q })}`);
  const [editing, setEditing] = useState<Post | 'new' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <AdminPage
      title="Blog"
      subtitle="Guides and news on /blog."
      actions={
        <button className={btn.primary} onClick={() => setEditing('new')}>
          <PlusIcon className="w-4 h-4" /> New post
        </button>
      }
    >
      <div className="mb-5">
        <Tabs tabs={TABS} active={status} onChange={setStatus} />
      </div>
      <ListToolbar search={search} onSearch={setSearch} placeholder="Search titles" />
      <Feedback error={error} notice={notice} className="mb-4" />
      {!data ? (
        <Spinner />
      ) : data.length === 0 ? (
        <EmptyState title="No posts">Write the first one with “New post”.</EmptyState>
      ) : (
        <Table minWidth={860}>
          <thead className="bg-surface">
            <tr>
              <Th>Post</Th>
              <Th>Tags</Th>
              <Th>Published</Th>
              <Th>Updated</Th>
              <Th>SEO</Th>
              <Th>Status</Th>
            </tr>
          </thead>
          <tbody>
            {data.map((p) => {
              const checks = seoChecks(p);
              const s = score(checks);
              return (
                <tr key={p._id} className="border-t border-line hover:bg-surface/60 cursor-pointer" onClick={() => setEditing(p)}>
                  <Td>
                    <div className="font-extrabold">{p.title}</div>
                    <div className="text-[12.5px] text-muted font-mono">/blog/{p.slug}</div>
                  </Td>
                  <Td>
                    <div className="flex gap-1 flex-wrap">
                      {p.tags.map((t) => (
                        <Tag key={t}>{t}</Tag>
                      ))}
                    </div>
                  </Td>
                  <Td className="text-[13px]">{p.publishedAt ? date(p.publishedAt) : '—'}</Td>
                  <Td className="text-[13px]">{date(p.updatedAt)}</Td>
                  <Td>
                    <Tag tone={s >= 7 ? 'good' : s >= 5 ? 'warn' : 'bad'}>
                      {s}/{checks.length}
                    </Tag>
                  </Td>
                  <Td>{isScheduled(p) ? <Tag tone="info">Scheduled</Tag> : p.status === 'published' ? <Tag tone="good">Published</Tag> : <Tag>Draft</Tag>}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
      {editing && (
        <Editor
          post={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null);
            setNotice(message);
            void reload();
          }}
        />
      )}
    </AdminPage>
  );
}

export default function AdminBlogPage() {
  return (
    <RequireCapability capability="content.manage">
      <BlogAdmin />
    </RequireCapability>
  );
}
