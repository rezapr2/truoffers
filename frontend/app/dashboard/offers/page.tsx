'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { api, API_URL, errorMessage } from '@/lib/api';
import { useBusiness } from '@/lib/business-context';
import { useApi } from '@/lib/hooks';
import { calendarDate } from '@/lib/dates';
import type { RevisionValue } from '@/lib/scraper-types';
import { isMirrored, type Offer, type OfferSource } from '@/lib/types';
import { Alert, btn, EmptyState, Feedback, Spinner, StatusPill, Tabs } from '@/components/ui';
import { MoreIcon, PlusIcon } from '@/components/icons';
import ContentProducts from '../_components/ContentProducts';
import { FoodbellCard } from '../_components/Foodbell';
import { DashboardPage, PlanUsage } from '../_components/shared';
import { flagText, OFFER_TYPE_LABELS, offerSummary, REJECT_REASON_LABELS, REVISION_FIELD_LABELS, revisionText } from '../_components/offer-meta';

const TABS = [
  { value: 'live', label: 'Live' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'pending', label: 'Pending review' },
  { value: 'draft', label: 'Drafts' },
  { value: 'paused', label: 'Paused' },
  { value: 'expired', label: 'Expired' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'hidden', label: 'Removed' },
] as const;
type Tab = (typeof TABS)[number]['value'];

// An offer found on the business's website that an admin asked it to confirm.
interface PendingImport {
  _id: string;
  domain: string;
  title: string;
  terms?: string;
  promoCode?: string;
  minimumOrder?: number;
  endDate?: string;
  sources: OfferSource[];
}

function FoundOnYourWebsite({ businessId, onChange }: { businessId: string; onChange: () => void }) {
  const { data: pending, reload } = useApi<PendingImport[]>(`/businesses/${businessId}/imported-offers/pending`);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function answer(item: PendingImport, action: 'confirm' | 'reject') {
    setBusy(item._id);
    setError(null);
    try {
      await api(`/businesses/${businessId}/imported-offers/${item._id}/${action}`, { method: 'POST', body: JSON.stringify({}) });
      await reload();
      onChange();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (!pending?.length) return null;
  return (
    <div className="bg-peach-2/60 border border-primary/15 rounded-3xl p-4 sm:p-6 flex flex-col gap-4 mb-6">
      <div>
        <h3 className="font-display text-lg font-extrabold">Offers found on your website</h3>
        <p className="text-[13px] text-ink-soft">Confirm the ones that are right and they’ll be published as yours; you can edit them afterwards.</p>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {pending.map((item) => (
        <div key={item._id} className="bg-card border border-line rounded-2xl px-4 @lg:px-5 py-4 flex flex-col @xl:flex-row @xl:items-center gap-4">
          <div className="flex-1 min-w-0">
            <div className="font-extrabold">{item.title}</div>
            <div className="text-[13px] text-muted">
              {[item.promoCode && `Code ${item.promoCode}`, item.minimumOrder && `Min order £${item.minimumOrder}`, item.endDate && `Ends ${calendarDate(item.endDate)}`, item.terms]
                .filter(Boolean)
                .join(' · ')}
            </div>
            {item.sources[0] && (
              <a href={item.sources[0].url} target="_blank" rel="noopener noreferrer" className="text-[12px] font-bold text-primary break-all">
                Found on {item.sources[0].url}
              </a>
            )}
          </div>
          <div className="flex gap-2">
            <button disabled={busy === item._id} onClick={() => answer(item, 'confirm')} className={btn.smallPrimary}>
              Confirm
            </button>
            <button disabled={busy === item._id} onClick={() => answer(item, 'reject')} className={btn.smallDanger}>
              Not ours
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

// What the business's website now says about an offer it already has here.
interface OfferSuggestion {
  _id: string;
  offerId: string;
  title: string;
  domain: string;
  url?: string;
  changedFields: string[];
  current: Record<string, RevisionValue>;
  suggested: Record<string, RevisionValue>;
}

function ChangedOnYourWebsite({ businessId, verified, onAnswered }: { businessId: string; verified: boolean; onAnswered: (notice: string) => void }) {
  const { data: suggestions, reload } = useApi<OfferSuggestion[]>(`/businesses/${businessId}/offer-suggestions`);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function answer(item: OfferSuggestion, action: 'apply' | 'dismiss') {
    setBusy(item._id);
    setError(null);
    try {
      const done = await api<{ status?: string }>(`/businesses/${businessId}/offer-suggestions/${item._id}/${action}`, { method: 'POST', body: JSON.stringify({}) });
      await reload();
      onAnswered(action === 'dismiss' ? 'Kept as it was.' : done.status === 'pending' ? 'Updated from your website. Our team checks it before it’s live again.' : 'Updated from your website.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (!suggestions?.length) return null;
  return (
    <div className="bg-peach-2/60 border border-primary/15 rounded-3xl p-4 sm:p-6 flex flex-col gap-4 mb-6">
      <div>
        <h3 className="font-display text-lg font-extrabold">Changed on your website</h3>
        <p className="text-[13px] text-ink-soft">Your website says something different from these offers. They stay as they are unless you update them.</p>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {suggestions.map((item) => (
        <div key={item._id} className="bg-card border border-line rounded-2xl px-4 @lg:px-5 py-4 flex flex-col gap-3">
          <div className="font-extrabold wrap-anywhere">{item.title}</div>
          <dl className="flex flex-col gap-2 text-sm">
            {item.changedFields.map((field) => (
              <div key={field} className="grid @lg:grid-cols-[130px_minmax(0,1fr)] gap-x-4">
                <dt className="text-[13px] font-bold text-muted">{REVISION_FIELD_LABELS[field] ?? field}</dt>
                <dd className="wrap-anywhere">
                  <span className="text-muted line-through">{revisionText(field, item.current)}</span> <span aria-hidden="true">→</span>{' '}
                  <span className="font-extrabold">{revisionText(field, item.suggested)}</span>
                </dd>
              </div>
            ))}
          </dl>
          {item.url && (
            <a href={item.url} target="_blank" rel="noopener noreferrer" className="text-[12px] font-bold text-primary break-all">
              Found on {item.url}
            </a>
          )}
          <div className="flex gap-2 items-center flex-wrap">
            <button disabled={!verified || busy === item._id} onClick={() => answer(item, 'apply')} className={btn.smallPrimary}>
              Update my offer
            </button>
            <button disabled={busy === item._id} onClick={() => answer(item, 'dismiss')} className={btn.small}>
              Keep mine
            </button>
            {!verified && <span className="text-[12.5px] text-muted">You can update it once your business is verified.</span>}
          </div>
        </div>
      ))}
    </div>
  );
}

function RowMenu({ offer, qr, onAction }: { offer: Offer; qr: boolean; onAction: (action: string) => void }) {
  const [open, setOpen] = useState<'down' | 'up' | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(null);
    const escape = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  // Low on the screen it opens upwards, clear of the edge and of the tab bar on phones
  const toggle = () => setOpen(open ? null : window.innerHeight - ref.current!.getBoundingClientRect().bottom < 320 ? 'up' : 'down');
  const item = 'w-full text-left px-4 py-2 pointer-coarse:py-3 text-sm font-bold hover:bg-surface cursor-pointer';
  const pick = (action: string) => {
    setOpen(null);
    onAction(action);
  };
  return (
    // At the right-hand edge on phones too: the menu opens leftwards from here, and would leave the screen otherwise
    <div className="relative ml-auto @xl:ml-0" ref={ref}>
      <button aria-label="More actions" aria-expanded={!!open} onClick={toggle} className="w-9 h-9 rounded-full border border-line flex items-center justify-center hover:border-primary cursor-pointer">
        <MoreIcon className="w-4 h-4" />
      </button>
      {open && (
        <div className={`absolute right-0 z-20 w-56 bg-card border border-line rounded-2xl shadow-lg py-2 ${open === 'up' ? 'bottom-full mb-2' : 'top-full mt-2'}`}>
          {['active', 'scheduled'].includes(offer.status) && (
            <button className={item} onClick={() => pick('pause')}>
              Pause
            </button>
          )}
          {offer.status === 'paused' && (
            <button className={item} onClick={() => pick('resume')}>
              Resume
            </button>
          )}
          {['draft', 'rejected'].includes(offer.status) && (
            <button className={item} onClick={() => pick('submit')}>
              Submit for publishing
            </button>
          )}
          <button className={item} onClick={() => pick('duplicate')}>
            {offer.status === 'expired' ? 'Re-post as new draft' : 'Duplicate'}
          </button>
          {qr && offer.status === 'active' && (
            <a className={`${item} block`} href={`${API_URL}/qr/offer/${offer._id}.png?size=1024`} download={`offer-${offer._id}-qr.png`}>
              QR code
            </a>
          )}
          {offer.status === 'active' && (
            <Link className={`${item} block`} href={`/offer/${offer._id}`} target="_blank">
              View on site
            </Link>
          )}
          {!isMirrored(offer) && (
            <button className={`${item} text-danger`} onClick={() => pick('delete')}>
              Delete
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function OffersInner() {
  const { business, manage, reload: reloadBusiness } = useBusiness();
  const params = useSearchParams();
  const router = useRouter();
  const tab = (TABS.some((t) => t.value === params.get('tab')) ? params.get('tab') : 'live') as Tab;
  const { data, reload } = useApi<{ offers: Offer[]; counts: Record<string, number> }>(business ? `/businesses/${business._id}/offers/manage?tab=${tab}` : null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // The offer they have just posted, here or in the editor
  const [submitted, setSubmitted] = useState<string | null>(null);
  const posted = submitted ?? params.get('posted');

  const refresh = useCallback(async () => {
    await reload();
    await reloadBusiness();
  }, [reload, reloadBusiness]);

  if (!business || !manage) return <Spinner />;
  const canPromote = manage.myRole === 'owner' && business.verificationLevel >= 2;

  async function act(offer: Offer, action: string) {
    setError(null);
    setNotice(null);
    try {
      if (action === 'delete') {
        if (!confirm(`Delete “${offer.title}”? This can’t be undone.`)) return;
        await api(`/offers/${offer._id}`, { method: 'DELETE' });
        setNotice('Offer deleted.');
      } else if (action === 'duplicate') {
        const copy = await api<Offer>(`/offers/${offer._id}/duplicate`, { method: 'POST' });
        router.push(`/dashboard/offers/${copy._id}/edit`);
        return;
      } else if (action === 'submit') {
        const res = await api<{ decision: { status: string } }>(`/offers/${offer._id}/submit`, { method: 'POST' });
        setNotice(res.decision.status === 'active' ? 'Your offer is live.' : res.decision.status === 'draft' ? 'Saved. It goes live once your business is verified.' : 'Sent for review. We’ll let you know when it’s approved.');
        setSubmitted(res.decision.status === 'draft' ? null : offer._id);
      } else {
        await api(`/offers/${offer._id}/${action}`, { method: 'POST' });
        setNotice(action === 'pause' ? 'Offer paused.' : 'Offer resumed.');
      }
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <DashboardPage
      title="My offers"
      subtitle={<PlanUsage manage={manage} />}
      actions={
        <Link href="/dashboard/offers/new" className={btn.primary}>
          <PlusIcon className="w-4 h-4" /> Post an offer
        </Link>
      }
    >
      <FoundOnYourWebsite businessId={business._id} onChange={refresh} />
      <ChangedOnYourWebsite
        businessId={business._id}
        verified={business.verificationLevel >= 2}
        onAnswered={(done) => {
          setError(null);
          setNotice(done);
          void refresh();
        }}
      />
      <div className="mb-5">
        <Tabs scroll tabs={TABS} active={tab} counts={data?.counts as Partial<Record<Tab, number>>} onChange={(value) => router.replace(`/dashboard/offers?tab=${value}`)} />
      </div>
      <Feedback error={error} notice={notice} className="mb-4" />
      {posted && <FoodbellCard key={business._id} place="offer_posted" className="mb-6" />}
      {posted && (
        <ContentProducts offerId={posted} title="Get your new offer seen" className="mb-6">
          Our team can make something for you to share. You send the photos, we do the rest.
        </ContentProducts>
      )}

      {!data ? (
        <Spinner />
      ) : data.offers.length === 0 ? (
        <EmptyState
          title={tab === 'live' ? 'No live offers yet' : 'Nothing here'}
          action={tab === 'live' ? <Link href="/dashboard/offers/new" className={btn.primary}>Post your first offer</Link> : undefined}
        >
          {tab === 'live' ? 'Your first offer is the fastest way to get found.' : 'Offers in this state will show up here.'}
        </EmptyState>
      ) : (
        // Not overflow-hidden: a row's menu reaches past the end of the list
        <div className="border border-line rounded-3xl">
          <div className="hidden @3xl:grid grid-cols-[minmax(0,1fr)_110px_120px_200px] gap-4 px-5 py-3 bg-surface rounded-t-3xl text-[12px] font-extrabold uppercase tracking-wide text-muted">
            <span>Offer</span>
            <span>Views / clicks</span>
            <span>Status</span>
            <span className="text-right">Actions</span>
          </div>
          {data.offers.map((offer) => (
            <div
              key={offer._id}
              // Narrow: a card with its status in the corner, then the figures and the buttons. Wide: a table row.
              className="grid grid-cols-1 @xl:grid-cols-[minmax(0,1fr)_auto] @3xl:grid-cols-[minmax(0,1fr)_110px_120px_200px] gap-x-4 gap-y-3 px-4 @lg:px-5 py-4 border-t border-line @max-3xl:nth-2:border-t-0 items-center"
            >
              <div className="min-w-0 wrap-anywhere @xl:col-span-2 @3xl:col-span-1">
                <div className="flex items-center gap-x-2 gap-y-1 flex-wrap">
                  <span className="font-display font-extrabold text-primary">{offer.displayLabel}</span>
                  <StatusPill status={offer.status} className="ml-auto @3xl:hidden" />
                  <span className="w-full @3xl:w-auto font-extrabold line-clamp-2">{offer.title}</span>
                </div>
                <div className="text-[13px] text-muted mt-0.5">
                  {OFFER_TYPE_LABELS[offer.discountType] ?? offer.discountType} · {offerSummary(offer)}
                </div>
                {offer.status === 'rejected' && (
                  <div className="text-[13px] font-bold text-danger mt-1">
                    {REJECT_REASON_LABELS[offer.rejectReasonCode ?? ''] ?? 'Needs changes'}
                    {offer.moderationNote ? `: ${offer.moderationNote}` : ''}
                  </div>
                )}
                {offer.status === 'pending' && offer.moderationFlags?.length ? (
                  <div className="text-[13px] font-semibold text-[#7a5408] mt-1">A moderator checks it because the {offer.moderationFlags.map(flagText).join(' and ')}.</div>
                ) : null}
                {offer.status === 'draft' && offer.submitWhenVerified && <div className="text-[13px] font-semibold text-muted mt-1">Goes for publishing as soon as your business is verified.</div>}
                {offer.imported && (
                  <div className="text-[12.5px] text-muted mt-1">
                    From your website ({offer.imported.domain}){offer.imported.managedBy === 'merchant_managed' ? ' · managed by you' : ' · stays as it is until you change it'}
                  </div>
                )}
                {isMirrored(offer) && (
                  <div className="text-[12.5px] text-muted mt-1">
                    From your Foodbell site · <Link href="/dashboard/foodbell" className="font-bold text-primary">change or switch it off in Foodbell</Link>
                  </div>
                )}
                {offer.sourceChanged && <div className="text-[13px] font-bold text-star mt-1">Your website shows something different now, or no longer shows this offer.</div>}
              </div>
              <div className="text-sm font-bold">
                {offer.impressions}
                <span className="@3xl:hidden text-muted font-semibold"> {offer.impressions === 1 ? 'view' : 'views'} · </span>
                <span className="hidden @3xl:inline text-muted font-semibold"> / </span>
                <span className="@3xl:text-muted @3xl:font-semibold">{offer.orderClicks}</span>
                <span className="@3xl:hidden text-muted font-semibold"> {offer.orderClicks === 1 ? 'click' : 'clicks'}</span>
              </div>
              <div className="hidden @3xl:block">
                <StatusPill status={offer.status} />
              </div>
              <div className="flex @xl:justify-end items-center gap-2">
                {offer.status === 'active' && canPromote && (
                  <Link href={`/dashboard/promote?offer=${offer._id}`} className={btn.smallPrimary}>
                    Promote
                  </Link>
                )}
                {!['expired', 'removed', 'hidden_by_reports', 'possibly_removed', 'expiry_review'].includes(offer.status) && !isMirrored(offer) && (
                  <Link href={`/dashboard/offers/${offer._id}/edit`} className={btn.small}>
                    Edit
                  </Link>
                )}
                <RowMenu offer={offer} qr={!!manage.plan.flags.qrCodes} onAction={(action) => act(offer, action)} />
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="text-[13px] text-muted mt-4">Rejected offers show the moderator’s reason. Promote unlocks once an offer is live and your business is verified.</p>
    </DashboardPage>
  );
}

export default function OffersPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <OffersInner />
    </Suspense>
  );
}
