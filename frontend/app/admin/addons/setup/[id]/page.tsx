'use client';

import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import OfferEditor from '@/app/dashboard/_components/OfferEditor';
import { Alert, btn, Card, Feedback, Field, inputClass, Modal, SectionTitle, Spinner, StatusPill, Tag } from '@/components/ui';
import { addonStatus, OPEN_WORK } from '@/lib/addons';
import { api } from '@/lib/api';
import { StaffBusinessProvider } from '@/lib/business-context';
import { date, dateTime } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';
import type { Offer } from '@/lib/types';
import { AdminPage, RequireCapability } from '../../../_components/admin-ui';
import AskOwner from '../../AskOwner';
import { draftOf, formOf, type PageForm, type Work } from './page-draft';
import PageFields from './PageFields';
import PosterStep from './PosterStep';
import SetupOffers from './SetupOffers';

/** What the owner told us, beside the form while we fill it in. */
function Brief({ work }: { work: Work }) {
  const { order, business } = work;
  const rows: [string, React.ReactNode][] = [
    ['Offers they want', order.offersWanted],
    ['Notes', order.brief],
    ['Call them on', order.contactPhone],
    ['Shop', [business.address, business.town, business.postcode, business.phone].filter(Boolean).join(', ')],
    ['Note for the team', order.staffNote],
  ];
  return (
    <Card className="flex flex-col gap-3.5 text-sm">
      <SectionTitle className="mb-0!">What they asked for</SectionTitle>
      {rows.map(
        ([label, value]) =>
          value && (
            <div key={label}>
              <div className="text-[12px] font-bold text-muted mb-0.5">{label}</div>
              <p className="whitespace-pre-wrap wrap-anywhere">{value}</p>
            </div>
          ),
      )}
      <Link href={`/takeaway/${business.slug}`} className={btn.link}>
        See their page now
      </Link>
    </Card>
  );
}

/** Whose turn it is, when that isn't simply ours. */
function Turn({ order, busy, onTakeBack }: { order: Work['order']; busy: boolean; onTakeBack: () => void }) {
  if (order.ownerApprovedAt) {
    return (
      <Alert tone="success" title="The owner approved it">
        Their page went live on {dateTime(order.ownerApprovedAt)}.{order.posterSentAt ? '' : ' Post the QR poster to finish.'}
      </Alert>
    );
  }
  if (order.status === 'ready_to_check') {
    return (
      <Alert
        tone="info"
        title="The owner is checking it"
        action={
          <button type="button" className={btn.small} disabled={busy} onClick={onTakeBack}>
            Take it back
          </button>
        }
      >
        We sent it on {dateTime(order.readyAt)}. Take it back if you need to change something.
      </Alert>
    );
  }
  if (order.status === 'waiting_for_owner') return <Alert tone="info" title="Waiting for the owner’s answer">You can carry on meanwhile.</Alert>;
  if (!OPEN_WORK.includes(order.status)) return <Alert tone="warning">This order is {addonStatus(order, 'staff').label.toLowerCase()}. Nothing here can be changed.</Alert>;
  const last = order.messages.at(-1);
  if (order.ownerSent && last?.from === 'owner') {
    return (
      <Alert tone="warning" title={order.ownerSent === 'changes' ? 'The owner asked for changes' : 'The owner answered'}>
        <span className="whitespace-pre-wrap wrap-anywhere">{last.text}</span>
      </Alert>
    );
  }
  return null;
}

function Workspace({ loaded, reload }: { loaded: Work; reload: () => Promise<void> }) {
  const [work, setWork] = useState(loaded);
  const [form, setForm] = useState<PageForm>(() => formOf(loaded));
  const [saved, setSaved] = useState(form);
  // Undefined: not writing an offer. Null: a new one
  const [offer, setOffer] = useState<Offer | null | undefined>(undefined);
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState('');
  const action = useAction();
  const { order, business } = work;
  const base = `/admin/addons/orders/${order._id}`;
  const dirty = form !== saved && JSON.stringify(form) !== JSON.stringify(saved);
  const working = OPEN_WORK.includes(order.status) && !order.ownerApprovedAt;
  const locked = !working || order.status === 'ready_to_check';
  const { status, label } = addonStatus(order, 'staff');

  // An hour of typing is easily lost with the tab
  useEffect(() => {
    if (!dirty) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', stay);
    return () => window.removeEventListener('beforeunload', stay);
  }, [dirty]);

  const saveDraft = async () => {
    const next = await api<Work>(`${base}/setup`, { method: 'PATCH', body: JSON.stringify(draftOf(form, business)) });
    const fresh = formOf(next);
    setWork(next);
    setForm(fresh);
    setSaved(fresh);
    return next;
  };
  const save = () => action.run('save', saveDraft, 'Saved. The owner can’t see it yet.');
  const send = async () => {
    const next = await action.run(
      'send',
      async () => {
        if (dirty) await saveDraft();
        return api<Work>(`${base}/setup/send`, { method: 'POST', body: JSON.stringify({ note: note.trim() || undefined }) });
      },
      'Sent. The owner has been told.',
    );
    setSending(false);
    if (!next) return;
    setWork(next);
    setNote('');
  };
  const refresh = async () => setWork(await api<Work>(`${base}/setup`));
  const takeBack = async () => {
    if (await action.run('back', () => api(base, { method: 'PATCH', body: JSON.stringify({ status: 'in_progress' }) }))) await refresh().catch(reload);
  };

  if (offer !== undefined) {
    return (
      <AdminPage title={offer ? 'Edit the offer' : 'Write an offer'} subtitle={business.name}>
        {order.offersWanted && (
          <Alert tone="info" title="What the owner wants" className="mb-6">
            <span className="whitespace-pre-wrap wrap-anywhere">{order.offersWanted}</span>
          </Alert>
        )}
        <div className="@container">
          <StaffBusinessProvider businessId={business._id}>
            <OfferEditor
              offer={offer ?? undefined}
              draftFor={{
                path: `${base}/setup/offers`,
                onDone: (changed) => {
                  setOffer(undefined);
                  if (changed) void refresh().catch(reload);
                },
              }}
            />
          </StaffBusinessProvider>
        </div>
      </AdminPage>
    );
  }

  const poster = <PosterStep order={order} open={OPEN_WORK.includes(order.status)} onChanged={setWork} />;
  return (
    <AdminPage
      title={business.name}
      subtitle={`${order.name}, ordered ${date(order.createdAt)}`}
      actions={
        <>
          {order.test && <Tag tone="info">Test</Tag>}
          <StatusPill status={status} label={label} />
          <Link href="/admin/addons" className={btn.small}>
            All orders
          </Link>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        <Turn order={order} busy={!!action.busy} onTakeBack={() => void takeBack()} />
        <div className="grid xl:grid-cols-[minmax(0,1fr)_320px] gap-6 items-start">
          <div className="flex flex-col gap-6 xl:order-2 xl:sticky xl:top-6">
            <Brief work={work} />
            {(working || order.messages.length > 0) && (
              <Card>
                <AskOwner orderId={order._id} messages={order.messages} mayAsk={working} onAsked={refresh} />
              </Card>
            )}
            {!order.ownerApprovedAt && poster}
          </div>
          <div className="flex flex-col gap-6 min-w-0">
            {/* All that is left to do once they have approved */}
            {order.ownerApprovedAt && poster}
            <SetupOffers work={work} locked={locked} onEdit={setOffer} onChanged={setWork} />
            {working && (
              // One switch for every box while the owner is checking
              <fieldset disabled={locked} className="min-w-0 flex flex-col gap-6">
                <PageFields work={work} setWork={setWork} form={form} setForm={setForm} />
              </fieldset>
            )}
            {working && !locked && (
              <div className="sticky bottom-0 z-10 bg-card/95 backdrop-blur border-t border-line py-4 flex flex-col gap-3">
                <Feedback error={action.error} notice={dirty ? null : action.notice} />
                <div className="flex items-center gap-3 flex-wrap">
                  <button type="button" className={btn.primary} disabled={!!action.busy} onClick={() => setSending(true)}>
                    Send to the owner
                  </button>
                  <button type="button" className={btn.secondary} disabled={!!action.busy || !dirty} onClick={() => void save()}>
                    {action.busy === 'save' ? 'Saving…' : 'Save'}
                  </button>
                  {dirty && <span className="text-[13px] text-muted">Not saved yet</span>}
                </div>
              </div>
            )}
            {locked && <Feedback error={action.error} notice={action.notice} />}
          </div>
        </div>
      </div>
      <Modal
        open={sending}
        onClose={() => setSending(false)}
        title="Send it to the owner?"
        footer={
          <>
            <button type="button" className={btn.secondary} onClick={() => setSending(false)}>
              Not yet
            </button>
            <button type="button" className={btn.primary} disabled={!!action.busy} onClick={() => void send()}>
              {action.busy ? 'Sending…' : 'Send'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-muted">They get an email, check the page and {work.offers.length ? 'the offers' : 'approve it'}. Nothing goes live until they approve.</p>
          <Field label="Message to the owner (optional)">
            <textarea className={`${inputClass} min-h-24`} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
      </Modal>
    </AdminPage>
  );
}

function SetupPage({ id }: { id: string }) {
  const { data, error, reload } = useApi<Work>(`/admin/addons/orders/${id}/setup`);
  if (error) {
    return (
      <AdminPage title="Done-for-you setup">
        <Alert tone="danger">{error}</Alert>
      </AdminPage>
    );
  }
  return data ? <Workspace loaded={data} reload={reload} /> : <Spinner />;
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <RequireCapability capability="business.edit">
      <SetupPage key={id} id={id} />
    </RequireCapability>
  );
}
