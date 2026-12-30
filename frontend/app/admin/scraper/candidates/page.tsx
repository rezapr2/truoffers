'use client';

import Link from 'next/link';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { ukDateInputValue, ukDayMonth } from '@/lib/dates';
import { date } from '@/lib/format';
import type { CandidateList, CandidateStatus, ConfidenceBand, PendingBranch } from '@/lib/scraper-types';
import BranchDecision from '../_components/BranchDecision';
import { useOverview } from '../_components/overview';
import { useSelection } from '../../_components/admin-ui';
import { btn, ConfidenceBadge, EmptyState, ErrorNote, inputClass, Pager, StatusPill, Tabs, useAction } from '../_components/ui';

const VIEWS = [
  { value: 'offers', label: 'Offers' },
  { value: 'matches', label: 'Business matches' },
] as const;

const STATUSES: { value: '' | CandidateStatus; label: string }[] = [
  { value: '', label: 'Open (all awaiting a decision)' },
  { value: 'pending_review', label: 'Pending review' },
  { value: 'awaiting_merchant_confirmation', label: 'Awaiting the business' },
  { value: 'needs_reextraction', label: 'Needs re-extraction' },
  { value: 'failed_extraction', label: 'Failed extraction' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'merged', label: 'Merged' },
];

const BANDS: { value: '' | ConfidenceBand; label: string }[] = [
  { value: '', label: 'Any confidence' },
  { value: 'high', label: 'High (90+)' },
  { value: 'review_recommended', label: 'Review recommended (70–89)' },
  { value: 'manual_investigation', label: 'Investigate (40–69)' },
  { value: 'failed', label: 'Failed (<40)' },
];

const FOUND_AT = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } as const;

// Approved and merged finds are part of a live offer: nothing to clear
const REMOVABLE: CandidateStatus[] = ['pending_review', 'awaiting_merchant_confirmation', 'needs_reextraction', 'failed_extraction'];

const offers = (n: number) => `${n.toLocaleString('en-GB')} offer${n === 1 ? '' : 's'}`;

function MatchesView() {
  const { refresh } = useOverview();
  const [branches, setBranches] = useState<PendingBranch[] | null>(null);
  const load = useCallback(() => {
    void api<PendingBranch[]>('/admin/scraper/websites/pending-branches').then(setBranches).catch(() => {});
  }, []);
  useEffect(load, [load]);

  if (!branches) return <div className="py-10 text-center text-muted font-bold">Loading…</div>;
  if (branches.length === 0) return <EmptyState>Every branch found so far is matched to a listing.</EmptyState>;
  return (
    <div className="flex flex-col gap-4">
      {branches.map((item) => (
        <div key={`${item.websiteId}${item.branch.branchPath}`} className="bg-card border border-line rounded-2xl p-5 flex flex-col gap-3">
          <Link href={`/admin/scraper/websites/${item.websiteId}`} className="text-sm font-extrabold hover:text-primary">
            {item.domain}
          </Link>
          <BranchDecision websiteId={item.websiteId} branch={item.branch} onDone={() => { load(); refresh(); }} />
        </div>
      ))}
    </div>
  );
}

export default function CandidatesPage() {
  const [view, setView] = useState<'offers' | 'matches'>('offers');
  const [status, setStatus] = useState<'' | CandidateStatus>('');
  const [band, setBand] = useState<'' | ConfidenceBand>('');
  const [duplicate, setDuplicate] = useState(false);
  const [websiteId, setWebsiteId] = useState('');
  const [query, setQuery] = useState('');
  const [foundFrom, setFoundFrom] = useState('');
  const [foundTo, setFoundTo] = useState('');
  const [sort, setSort] = useState<'newest' | 'confidence'>('newest');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<CandidateList | null>(null);
  const { overview, refresh } = useOverview();
  const { selected, toggle, setAll, clear } = useSelection();
  const [allMatching, setAllMatching] = useState(false);
  // What the last removal took out, for Undo; no ids when it was everything matching
  const [done, setDone] = useState<{ text: string; undo?: string[] } | null>(null);
  const { busy, error, run } = useAction();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- filters come from the URL, which is only readable after mount
    if (params.get('tab') === 'matches') setView('matches');
    if (params.get('websiteId')) setWebsiteId(params.get('websiteId')!);
  }, []);

  const filters = useMemo(
    () => ({
      ...(status && { status }),
      ...(band && { band }),
      ...(duplicate && { duplicate }),
      ...(websiteId && { websiteId }),
      ...(query.trim() && { q: query.trim() }),
      ...(foundFrom && { foundFrom }),
      ...(foundTo && { foundTo }),
    }),
    [status, band, duplicate, websiteId, query, foundFrom, foundTo],
  );

  // The filters of the list on screen: "all matching" must never mean filters typed since
  const [listed, setListed] = useState<typeof filters>({});
  const latest = useRef(0);

  const load = useCallback(() => {
    const request = ++latest.current;
    const params = new URLSearchParams({ page: String(page), limit: '25', sort });
    for (const [key, value] of Object.entries(filters)) params.set(key, String(value));
    // Ticks never outlive the list they were made on
    clear();
    setAllMatching(false);
    return api<CandidateList>(`/admin/scraper/candidates?${params}`)
      .then((list) => {
        if (request !== latest.current) return;
        setData(list);
        setListed(filters);
        // The last page was cleared
        if (list.pages > 0 && page > list.pages) setPage(list.pages);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `clear` only empties the ticks and is new on every render
  }, [page, filters, sort]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch when the filters or page change
    if (view === 'offers') void load();
  }, [view, load]);

  const showDays = (from: string, to: string) => {
    setFoundFrom(from);
    setFoundTo(to);
    setPage(1);
  };

  const restoring = status === 'rejected';
  const selectable = (data?.items ?? []).filter((c) => (restoring ? c.status === 'rejected' && !c.excerptsRedactedAt : REMOVABLE.includes(c.status))).map((c) => c._id);
  const pageTicked = selectable.length > 0 && selectable.every((id) => selected.has(id));
  const count = allMatching ? (data?.total ?? 0) : selected.size;

  async function bulk(action: 'reject' | 'restore', ids?: string[]) {
    if (!ids && !confirm(`Remove all ${offers(count)} that match these filters?`)) return;
    setDone(null);
    const body = ids ? { action, candidateIds: ids } : { action, matching: { ...listed, listedAt: data!.listedAt } };
    const result = await run(() => api<{ changed: number }>('/admin/scraper/candidates/bulk', { method: 'POST', body: JSON.stringify(body) }));
    if (!result) return;
    setDone(
      action === 'reject'
        ? { text: `Removed ${offers(result.changed)}. The robot won’t bring the same ones back.${ids ? '' : ' They are under Rejected if you need one back.'}`, undo: ids }
        : { text: `Put ${offers(result.changed)} back in the queue.` },
    );
    void load();
    refresh();
  }

  return (
    <div className="flex flex-col gap-5">
      <Tabs tabs={VIEWS} active={view} onChange={setView} counts={{ offers: overview?.candidatesAwaitingReview, matches: overview?.branchesAwaitingMatch }} />

      {view === 'matches' && <MatchesView />}

      {view === 'offers' && (
        <>
          <div className="flex gap-3 flex-wrap items-center">
            <select value={status} onChange={(e) => { setStatus(e.target.value as '' | CandidateStatus); setPage(1); }} className={inputClass}>
              {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
            <select value={band} onChange={(e) => { setBand(e.target.value as '' | ConfidenceBand); setPage(1); }} className={inputClass}>
              {BANDS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
            </select>
            <select aria-label="Sort by" value={sort} onChange={(e) => { setSort(e.target.value as typeof sort); setPage(1); }} className={inputClass}>
              <option value="newest">Newest first</option>
              <option value="confidence">Highest confidence first</option>
            </select>
            <div className="flex items-center gap-x-3 gap-y-2 flex-wrap text-sm font-bold">
              <label className="flex items-center gap-2">
                Found from
                <input type="date" value={foundFrom} max={foundTo || undefined} onChange={(e) => showDays(e.target.value, foundTo)} className={inputClass} />
              </label>
              <label className="flex items-center gap-2">
                to
                <input type="date" value={foundTo} min={foundFrom || undefined} onChange={(e) => showDays(foundFrom, e.target.value)} className={inputClass} />
              </label>
              {(foundFrom || foundTo) && (
                <button className="text-primary cursor-pointer" onClick={() => showDays('', '')}>
                  All dates
                </button>
              )}
            </div>
            <label className="flex items-center gap-2 text-sm font-bold">
              <input type="checkbox" checked={duplicate} onChange={(e) => { setDuplicate(e.target.checked); setPage(1); }} className="accent-primary" />
              Possible duplicates only
            </label>
            <input value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} placeholder="Search title or domain" className={`${inputClass} flex-1 min-w-48`} />
            {websiteId && (
              <button className="text-sm font-bold text-primary cursor-pointer" onClick={() => { setWebsiteId(''); setPage(1); }}>
                Showing one website · clear
              </button>
            )}
          </div>

          <ErrorNote error={error} />
          {done && (
            <div role="status" className="bg-tint-blue text-sm font-bold rounded-xl px-4 py-3 flex items-center gap-3 flex-wrap">
              {done.text}
              {done.undo && (
                <button className="text-primary font-extrabold cursor-pointer" disabled={busy} onClick={() => void bulk('restore', done.undo)}>
                  Undo
                </button>
              )}
            </div>
          )}

          {selectable.length > 0 && (
            <div className="flex items-center gap-x-4 gap-y-2 flex-wrap text-sm font-bold min-h-10 px-6">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pageTicked}
                  onChange={(e) => { setAll(selectable, e.target.checked); setAllMatching(false); }}
                  className="accent-primary w-4 h-4"
                />
                Select this page
              </label>
              {!restoring && pageTicked && !allMatching && data!.total > selectable.length && (
                <button className="text-primary cursor-pointer" onClick={() => setAllMatching(true)}>
                  Select all {offers(data!.total)} that match
                </button>
              )}
              {count > 0 && (
                <button className={restoring ? btn.outline : btn.danger} disabled={busy} onClick={() => void bulk(restoring ? 'restore' : 'reject', allMatching ? undefined : [...selected])}>
                  {restoring ? `Put ${offers(count)} back` : `Remove ${offers(count)}`}
                </button>
              )}
            </div>
          )}

          <div className="flex flex-col gap-3">
            {data?.items.map((c, i) => {
              // Listed by when each was last found: a check that finds an offer again brings it up to that day.
              const day = ukDateInputValue(c.lastCheckedAt);
              const newDay = sort === 'newest' && (i === 0 || ukDateInputValue(data.items[i - 1].lastCheckedAt) !== day);
              const foundBefore = ukDateInputValue(c.createdAt) !== day;
              return (
                <Fragment key={c._id}>
                  {newDay && (
                    <div className="flex items-baseline gap-3 flex-wrap px-6 mt-3 first:mt-0">
                      <h2 className="font-display font-extrabold">{date(c.lastCheckedAt, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</h2>
                      {!(foundFrom === day && foundTo === day) && (
                        <button className="text-primary text-[13px] font-bold cursor-pointer" onClick={() => showDays(day, day)}>
                          Only this day
                        </button>
                      )}
                    </div>
                  )}
                  <div className="bg-card border border-line rounded-2xl pl-6 flex items-center gap-4 hover:shadow-lg transition-shadow">
                    {selectable.length > 0 && (
                      <input
                        type="checkbox"
                        aria-label={`Select ${c.title}`}
                        checked={selected.has(c._id)}
                        disabled={!selectable.includes(c._id)}
                        onChange={() => { toggle(c._id); setAllMatching(false); }}
                        className="accent-primary w-4 h-4 flex-none cursor-pointer disabled:opacity-30"
                      />
                    )}
                    <Link href={`/admin/scraper/candidates/${c._id}`} className="flex-1 min-w-0 pr-6 py-4 flex flex-col md:flex-row md:items-center gap-3">
                      <ConfidenceBadge score={c.confidenceScore} band={c.confidenceBand} />
                      <div className="flex-1 min-w-0">
                        <div className="font-extrabold truncate">{c.title}</div>
                        <div className="text-[13px] font-semibold text-muted">
                          {c.domain} · {c.offerType.replace(/_/g, ' ')}
                          {c.branchPaths.length > 1 ? ` · ${c.branchPaths.length} branches` : ''} · found {ukDayMonth(c.lastCheckedAt, FOUND_AT)}
                          {foundBefore ? ` · first found ${ukDayMonth(c.createdAt, FOUND_AT)}` : ''}
                        </div>
                      </div>
                      <div className="flex gap-2 flex-wrap">
                        {/* A conflict has its own label, kept up to date by every check */}
                        {c.duplicate && c.duplicate.kind !== 'conflict' && <StatusPill status="delayed" label={c.duplicate.kind.replace(/_/g, ' ')} />}
                        {c.conflicts.length > 0 && <StatusPill status="failed" label="conflict" />}
                        <StatusPill status={c.status} />
                      </div>
                    </Link>
                  </div>
                </Fragment>
              );
            })}
            {data && data.items.length === 0 && <EmptyState>Nothing matches these filters.</EmptyState>}
          </div>
          {data && <Pager page={data.page} pages={data.pages} onChange={setPage} />}
        </>
      )}
    </div>
  );
}
