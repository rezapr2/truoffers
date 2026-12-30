'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, use, useEffect, useState } from 'react';
import AddonFilePreview from '@/components/AddonFilePreview';
import { DownloadIcon } from '@/components/icons';
import { Alert, btn, Card, Feedback, Field, inputClass, Modal, SectionTitle, Spinner, StatusPill, Tag, Toggle } from '@/components/ui';
import { addonStatus, type ContentOrder } from '@/lib/addons';
import { api, assetUrl } from '@/lib/api';
import { date, money } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';
import { DashboardPage, OwnerOnly } from '../../../_components/shared';

const DAY = { weekday: 'long', day: 'numeric', month: 'long' } as const;

/** The finished file, with what the owner can do about it: approve it or ask for changes, and download it after that. */
function Finished({ order, onChanged }: { order: ContentOrder; onChanged: (order: ContentOrder) => void }) {
  const action = useAction();
  const [asking, setAsking] = useState<'approve' | 'changes' | null>(null);
  const [social, setSocial] = useState(false);
  const [text, setText] = useState('');
  const file = order.file!;
  const waiting = order.review === 'waiting';
  const done = order.status === 'done';
  const thing = order.productKey === 'promo_video' ? 'video' : 'post';

  const send = async (path: string, body: object, notice: string) => {
    const next = await action.run(path, () => api<ContentOrder>(`/addon-orders/${order._id}/${path}`, { method: 'POST', body: JSON.stringify(body) }), notice);
    if (next) {
      setAsking(null);
      onChanged(next);
    }
  };
  const ask = (what: 'approve' | 'changes') => {
    action.setError(null);
    setAsking(what);
  };

  return (
    <Card className="flex flex-col gap-5 min-w-0">
      {!asking && <Feedback error={action.error} notice={action.notice} />}
      <AddonFilePreview file={file} />
      {file.note && (
        <div>
          <div className="text-[12px] font-bold text-muted mb-1">From our team</div>
          <p className="text-sm whitespace-pre-wrap wrap-anywhere">{file.note}</p>
        </div>
      )}
      {waiting && (
        <>
          <div className="flex gap-3 flex-wrap">
            <button type="button" className={btn.primary} disabled={!!action.busy} onClick={() => ask('approve')}>
              Approve
            </button>
            {!order.changeRequest && (
              <button type="button" className={btn.secondary} disabled={!!action.busy} onClick={() => ask('changes')}>
                Ask for changes
              </button>
            )}
          </div>
          <p className="text-[12.5px] text-muted -mt-2">
            {order.changeRequest ? (
              <>
                You’ve used your round of changes. If something is still wrong, <Link href="/dashboard/support" className={btn.link}>contact us</Link>.
              </>
            ) : (
              'One round of changes is included. You can download it once you approve it.'
            )}
          </p>
        </>
      )}
      {done && (
        <>
          <a href={assetUrl(file.downloadUrl)} className={`${btn.primary} self-start`}>
            <DownloadIcon className="w-4 h-4" /> Download
          </a>
          <div className="border-t border-line pt-5">
            <Toggle
              checked={!!order.social.allowed}
              disabled={!!action.busy}
              onChange={(allowed) => void send('social', { allowed }, allowed ? 'Thank you. We may post it too.' : 'Saved. We won’t post it.')}
              label={order.social.question}
              hint="Optional. You can change this at any time."
            />
          </div>
        </>
      )}

      <Modal
        open={asking === 'approve'}
        onClose={() => setAsking(null)}
        title={`Approve this ${thing}?`}
        footer={
          <>
            <button type="button" className={btn.secondary} onClick={() => setAsking(null)}>
              Not yet
            </button>
            <button type="button" className={btn.primary} disabled={!!action.busy} onClick={() => void send('approve', { fileId: file._id, social }, 'Approved. It’s ready to download.')}>
              Approve
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-5">
          <p className="text-sm text-muted">It’s final after this, so check the prices, dates and names first.</p>
          <Toggle checked={social} onChange={setSocial} label={order.social.question} hint="Optional. We only do it if you say yes, and you can change this later." />
          {action.error && <Alert tone="danger">{action.error}</Alert>}
        </div>
      </Modal>
      <Modal
        open={asking === 'changes'}
        onClose={() => setAsking(null)}
        title="What should we change?"
        footer={
          <>
            <button type="button" className={btn.secondary} onClick={() => setAsking(null)}>
              Cancel
            </button>
            <button type="button" className={btn.primary} disabled={!!action.busy || text.trim().length < 3} onClick={() => void send('changes', { fileId: file._id, text }, 'Sent. We’ll tell you when the new version is ready.')}>
              Send
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Your changes" hint="Your order includes one round, so please list everything.">
            <textarea className={`${inputClass} min-h-32`} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          {action.error && <Alert tone="danger">{action.error}</Alert>}
        </div>
      </Modal>
    </Card>
  );
}

/** Not paid yet: carry on at Stripe, or give it up. */
function Unpaid({ order, justPaid, reload }: { order: ContentOrder; justPaid: boolean; reload: () => Promise<void> }) {
  const action = useAction();
  if (justPaid) return <Alert tone="success" title="Thank you!">Your payment went through. We’re waiting for Stripe to confirm it, usually within a minute.</Alert>;
  return (
    <Alert
      tone="warning"
      title="Not paid yet"
      action={
        <span className="flex gap-2">
          <button
            type="button"
            className={btn.smallPrimary}
            disabled={!!action.busy}
            onClick={async () => {
              const page = await action.run('pay', () => api<{ url: string }>(`/addon-orders/${order._id}/pay`, { method: 'POST' }));
              if (page) window.location.href = page.url;
            }}
          >
            Pay now
          </button>
          <button
            type="button"
            className={btn.small}
            disabled={!!action.busy}
            onClick={async () => {
              await action.run('cancel', () => api(`/addon-orders/${order._id}/cancel`, { method: 'POST' }));
              await reload();
            }}
          >
            Cancel
          </button>
        </span>
      }
    >
      {action.error ?? 'We start once you’ve paid. We keep your order for 2 hours.'}
    </Alert>
  );
}

function Progress({ order }: { order: ContentOrder }) {
  const by = order.dueAt ? ` It should be ready to check by ${date(order.dueAt, DAY)}.` : '';
  if (order.status === 'cancelled') {
    return (
      <Alert tone="warning" title="This order was cancelled">
        {[order.cancelReason && `${order.cancelReason.replace(/\.?$/, '.')}`, order.refundedAt ? 'We’ve refunded you in full.' : order.refundDueAt && 'Your refund is on its way.'].filter(Boolean).join(' ') || 'Nothing was charged.'}
      </Alert>
    );
  }
  if (order.status === 'new') return <Alert tone="info" title="We’ve got your order">{`${by} We’ll email you.`.trim()}</Alert>;
  if (order.review === 'changes') {
    return (
      <Alert tone="info" title="We’re making your changes">
        We’ll email you when the new version is ready. You asked for: “{order.changeRequest?.text}”
      </Alert>
    );
  }
  if (order.status === 'in_progress' && !order.review) return <Alert tone="info" title="We’re working on it">{`${by} We’ll email you.`.trim()}</Alert>;
  return null;
}

function OrderPage({ id }: { id: string }) {
  const params = useSearchParams();
  const { data: order, error, reload, setData } = useApi<ContentOrder>(`/addon-orders/${id}`);
  const justPaid = params.get('checkout') === 'success';
  const confirming = justPaid && order?.status === 'pending_payment';

  // Stripe tells us about the payment a moment after it sends them back here
  useEffect(() => {
    if (!confirming) return;
    let tries = 0;
    const timer = setInterval(() => (++tries > 20 ? clearInterval(timer) : void reload()), 4000);
    return () => clearInterval(timer);
  }, [confirming, reload]);

  if (!order) return error ? <DashboardPage title="Order"><Alert tone="danger">{error}</Alert></DashboardPage> : <Spinner />;
  const { status, label } = addonStatus(order);
  return (
    <DashboardPage
      title={order.name}
      subtitle={order.offer?.title}
      actions={
        <span className="flex gap-2">
          {order.test && <Tag tone="info">Test</Tag>}
          <StatusPill status={status} label={label} />
        </span>
      }
    >
      <div className="flex flex-col gap-6">
        {order.status === 'pending_payment' ? <Unpaid order={order} justPaid={justPaid} reload={reload} /> : <Progress order={order} />}
        <div className={`grid gap-6 items-start ${order.file ? '@3xl:grid-cols-[minmax(0,1fr)_280px]' : ''}`}>
          {order.file && <Finished order={order} onChanged={setData} />}
          <Card className="flex flex-col gap-4 text-sm min-w-0">
            <SectionTitle className="mb-0!">What you ordered</SectionTitle>
            <div className="text-muted">
              {date(order.createdAt)} · {order.test ? 'Test, nothing charged' : `${money(order.price)} before VAT`}
            </div>
            {order.brief && <p className="whitespace-pre-wrap wrap-anywhere">{order.brief}</p>}
            {order.changeRequest && order.review !== 'changes' && (
              <div>
                <div className="text-[12px] font-bold text-muted mb-1">Changes you asked for</div>
                <p className="whitespace-pre-wrap wrap-anywhere">{order.changeRequest.text}</p>
              </div>
            )}
            {order.photos.length > 0 && (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(72px,1fr))] gap-2">
                {order.photos.map((p) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={p._id} src={assetUrl(p.url)} alt={p.kind === 'logo' ? 'Your logo' : p.name} className={`w-full aspect-square rounded-xl bg-surface ${p.kind === 'logo' ? 'object-contain' : 'object-cover'}`} />
                ))}
              </div>
            )}
            {order.resultUrl && !order.file && (
              <a href={order.resultUrl} target="_blank" rel="noopener noreferrer" className={`${btn.small} self-start`}>
                Open the finished work
              </a>
            )}
          </Card>
        </div>
        <Link href="/dashboard/addons" className="text-sm font-bold text-primary self-start py-2">
          ← All your orders
        </Link>
      </div>
    </DashboardPage>
  );
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <OwnerOnly pageTitle="Order">
      <Suspense fallback={<Spinner />}>
        <OrderPage key={id} id={id} />
      </Suspense>
    </OwnerOnly>
  );
}
