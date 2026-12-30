'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, use, useEffect, useState } from 'react';
import OrderMessages from '@/components/OrderMessages';
import { Alert, btn, Card, Field, inputClass, SectionTitle, Spinner, StatusPill, Tag } from '@/components/ui';
import { addonStatus, isSetup, type AddonFile, type ContentOrder, type ServiceOrder, type SetupOrder } from '@/lib/addons';
import { api, assetUrl } from '@/lib/api';
import { useBusiness } from '@/lib/business-context';
import { date, money } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';
import { DashboardPage, OwnerOnly } from '../../../_components/shared';
import { MAX_MB, MenuUploads, PhotoUploads, useUploads } from '../../_components/uploads';
import FinishedFile from './FinishedFile';
import SetupResult from './SetupResult';

const DAY = { weekday: 'long', day: 'numeric', month: 'long' } as const;
// As the API's MAX_PHOTOS and MAX_MENUS
const MAX_FILES = { photo: 10, menu: 5 };
const asSetup = (order: ServiceOrder): order is SetupOrder => isSetup(order.productKey);

/** Not paid yet: carry on at Stripe, or give it up. */
function Unpaid({ order, justPaid, reload }: { order: ServiceOrder; justPaid: boolean; reload: () => Promise<void> }) {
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

/** Where the order is, when there is nothing for them to do. */
function Progress({ order }: { order: ServiceOrder }) {
  const setup = asSetup(order);
  const by = !setup && order.dueAt ? ` It should be ready to check by ${date(order.dueAt, DAY)}.` : '';
  if (order.status === 'cancelled') {
    return (
      <Alert tone="warning" title="This order was cancelled">
        {[order.cancelReason && `${order.cancelReason.replace(/\.?$/, '.')}`, order.refundedAt ? 'We’ve refunded you in full.' : order.refundDueAt && 'Your refund is on its way.'].filter(Boolean).join(' ') || 'Nothing was charged.'}
      </Alert>
    );
  }
  if (order.status === 'new') return <Alert tone="info" title="We’ve got your order">{`${by} We’ll email you at every step.`.trim()}</Alert>;
  if (order.status !== 'in_progress') return null;
  if (order.ownerSent === 'changes') {
    return (
      <Alert tone="info" title="We’re making your changes">
        We’ll email you when the new version is ready.{!setup && order.changeRequest && ` You asked for: “${order.changeRequest.text}”`}
      </Alert>
    );
  }
  if (setup && order.ownerApprovedAt) return null;
  return <Alert tone="info" title="We’re working on it">{`${by} We’ll email you when it’s ready to check.`.trim()}</Alert>;
}

/** The team can't go on without something: their question, and the answer. */
function Answer({ order, businessId, onChanged }: { order: ServiceOrder; businessId: string; onChanged: (order: ServiceOrder) => void }) {
  const action = useAction();
  const uploads = useUploads(businessId);
  const [text, setText] = useState('');
  const files = uploads.ids('photo').length + uploads.ids('menu').length;
  const send = async () => {
    const body = { text: text.trim() || undefined, photoIds: uploads.ids('photo'), menuIds: uploads.ids('menu') };
    const next = await action.run('reply', () => api<ServiceOrder>(`/addon-orders/${order._id}/reply`, { method: 'POST', body: JSON.stringify(body) }));
    if (next) onChanged(next);
  };
  return (
    <div className="@container flex flex-col gap-4">
      <Field label="Your answer">
        <textarea className={`${inputClass} min-h-28`} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <div>
        <span className="text-sm font-extrabold block mb-2">Photos, if we asked for them</span>
        <PhotoUploads uploads={uploads} max={MAX_FILES.photo} />
        <p className="text-[12.5px] text-muted mt-2">JPEG, PNG or WebP, up to {MAX_MB} MB each.</p>
      </div>
      {asSetup(order) && <MenuUploads uploads={uploads} max={MAX_FILES.menu} />}
      {(uploads.error || action.error) && <Alert tone="danger">{uploads.error ?? action.error}</Alert>}
      <button type="button" className={`${btn.primary} self-start`} disabled={!!action.busy || !!uploads.uploading || (!text.trim() && !files)} onClick={() => void send()}>
        {action.busy ? 'Sending…' : 'Send answer'}
      </button>
    </div>
  );
}

function Messages({ order, onChanged }: { order: ServiceOrder; onChanged: (order: ServiceOrder) => void }) {
  const { business } = useBusiness();
  const asked = order.status === 'waiting_for_owner';
  if (!order.messages.length) return null;
  return (
    <Card className="flex flex-col gap-5 min-w-0">
      <SectionTitle className="mb-0!">{asked ? 'We need something from you' : 'Messages'}</SectionTitle>
      <OrderMessages messages={order.messages} reader="owner" />
      {asked && business && <Answer order={order} businessId={business._id} onChanged={onChanged} />}
    </Card>
  );
}

const fileName = (file: AddonFile) => (file.kind === 'logo' ? 'Your logo' : file.name);

/** What they asked for, in their own words, and the files they sent. */
function Ordered({ order }: { order: ServiceOrder }) {
  const setup = asSetup(order);
  const files = setup ? order.files : order.photos;
  const pictures = files.filter((f) => f.mime.startsWith('image/'));
  const documents = files.filter((f) => !f.mime.startsWith('image/'));
  const asked: [string, string | undefined][] = setup
    ? [
        ['Offers you’d like', order.offersWanted],
        ['Your menu', order.menuUrl],
        ['Notes', order.brief],
        ['Your poster goes to', order.deliveryAddress],
        ['Your number', order.contactPhone],
      ]
    : [
        ['Notes', order.brief],
        ['Changes you asked for', order.ownerSent === 'changes' ? undefined : order.changeRequest?.text],
      ];
  return (
    <Card className="flex flex-col gap-4 text-sm min-w-0">
      <SectionTitle className="mb-0!">What you ordered</SectionTitle>
      <div className="text-muted">
        {date(order.createdAt)} · {order.test ? 'Test, nothing charged' : `${money(order.price)} before VAT`}
      </div>
      {asked.map(
        ([label, value]) =>
          value && (
            <div key={label}>
              <div className="text-[12px] font-bold text-muted mb-0.5">{label}</div>
              <p className="whitespace-pre-wrap wrap-anywhere">{value}</p>
            </div>
          ),
      )}
      {pictures.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(72px,1fr))] gap-2">
          {pictures.map((p) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={p._id} src={assetUrl(p.url)} alt={fileName(p)} className={`w-full aspect-square rounded-xl bg-surface ${p.kind === 'logo' ? 'object-contain' : 'object-cover'}`} />
          ))}
        </div>
      )}
      {documents.map((f) => (
        <a key={f._id} href={assetUrl(f.url)} target="_blank" rel="noopener noreferrer" className={`${btn.link} wrap-anywhere`}>
          {fileName(f)}
        </a>
      ))}
      {order.resultUrl && (setup || !order.file) && (
        <a href={order.resultUrl} target="_blank" rel="noopener noreferrer" className={`${btn.small} self-start`}>
          Open the finished work
        </a>
      )}
    </Card>
  );
}

function OrderPage({ id }: { id: string }) {
  const params = useSearchParams();
  const { data: order, error, reload, setData } = useApi<ServiceOrder>(`/addon-orders/${id}`);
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
  const setup = asSetup(order);
  // The finished work, once there is some to see
  const result = setup ? order.status === 'ready_to_check' || !!order.ownerApprovedAt : !!order.file;
  return (
    <DashboardPage
      title={order.name}
      subtitle={setup ? order.business.name : order.offer?.title}
      actions={
        <span className="flex gap-2">
          {order.test && <Tag tone="info">Test</Tag>}
          <StatusPill status={status} label={label} />
        </span>
      }
    >
      <div className="flex flex-col gap-6">
        {order.status === 'pending_payment' ? <Unpaid order={order} justPaid={justPaid} reload={reload} /> : <Progress order={order} />}
        <div className={`grid gap-6 items-start ${result || order.messages.length ? '@3xl:grid-cols-[minmax(0,1fr)_280px]' : ''}`}>
          {(result || order.messages.length > 0) && (
            <div className="flex flex-col gap-6 min-w-0">
              <Messages key={order.messages.length} order={order} onChanged={setData} />
              {result && (setup ? <SetupResult order={order} onChanged={setData} /> : <FinishedFile order={order as ContentOrder} onChanged={setData} />)}
            </div>
          )}
          <Ordered order={order} />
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
