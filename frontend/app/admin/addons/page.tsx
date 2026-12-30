'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Alert, btn, Detail, Drawer, EmptyState, Feedback, Field, inputClass, Modal, Spinner, StatusPill, Tabs, Tag, Toggle } from '@/components/ui';
import { addonStatus, isContent, type AddonKey, type AddonOrder, type AddonOrderStatus } from '@/lib/addons';
import { api } from '@/lib/api';
import { can, useAuth } from '@/lib/auth-context';
import { date, dateTime, money, timeAgo } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';
import { AdminPage, qs, RequireCapability, Table, Td, Th } from '../_components/admin-ui';
import TestTakeaways, { type TestTakeaway } from '../_components/TestTakeaways';
import ContentWork, { type ContentFields } from './ContentWork';

interface Order extends AddonOrder, ContentFields {
  businessId?: { _id: string; name: string; slug: string; town?: string; address?: string; postcode?: string; phone?: string; orderUrl?: string; logoUrl?: string } | null;
  createdBy?: { name: string; email: string } | null;
  paymentId?: string;
  staffNote?: string;
}

interface Product {
  key: AddonKey;
  kind: string;
  name: string;
  description: string;
  price: number;
  per: string;
  cost?: number;
  /** Posts and videos: working days until the first version */
  deliveryDays?: number;
  testBusinessIds?: TestTakeaway[];
  active: boolean;
}
type StripeMode = 'live' | 'test' | null;

type Tab = 'new' | 'in_progress' | 'done' | 'cancelled' | 'prices';

const STATUSES: Record<Exclude<Tab, 'prices'>, AddonOrderStatus[]> = {
  new: ['new'],
  in_progress: ['in_progress'],
  done: ['done'],
  cancelled: ['cancelled', 'pending_payment'],
};
const EMPTY: Record<Exclude<Tab, 'prices'>, string> = {
  new: 'Nothing waiting to start',
  in_progress: 'Nothing in progress',
  done: 'Nothing finished yet',
  cancelled: 'Nothing cancelled or unpaid',
};

/** `onChanged` gets the order's new status when it moved. */
function OrderDrawer({ order, onClose, onChanged }: { order: Order; onClose: () => void; onChanged: (status?: AddonOrderStatus) => Promise<void> }) {
  const { user } = useAuth();
  const action = useAction();
  const [note, setNote] = useState(order.staffNote ?? '');
  const [resultUrl, setResultUrl] = useState(order.resultUrl ?? '');
  const [reason, setReason] = useState<string | null>(null);
  const works = ['new', 'in_progress', 'done'].includes(order.status);
  const open = ['new', 'in_progress'].includes(order.status);
  const mayCancel = open && can(user, order.paymentId ? 'billing.manage' : 'business.edit');
  const { status, label } = addonStatus(order, 'staff');
  const business = order.businessId;
  // Posts and videos are done when the owner approves them; staff can close one once there is a file
  const content = isContent(order.productKey);
  const mayFinish = !content || !!order.files?.some((f) => f.kind === 'result');

  const save = async (body: { status?: AddonOrderStatus }, notice: string) => {
    const saved = await action.run('save', () => api(`/admin/addons/orders/${order._id}`, { method: 'PATCH', body: JSON.stringify({ staffNote: note, resultUrl, ...body }) }), notice);
    if (saved) await onChanged(body.status);
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={order.name}
      subtitle={business ? `${business.name}${business.town ? `, ${business.town}` : ''}` : 'Deleted business'}
      footer={
        works || mayCancel ? (
          <>
            {works && order.status === 'new' && (
              <button className={btn.primary} disabled={!!action.busy} onClick={() => void save({ status: 'in_progress' }, 'Started')}>
                Start work
              </button>
            )}
            {works && order.status !== 'done' && mayFinish && (
              <button className={order.status === 'new' || content ? btn.secondary : btn.primary} disabled={!!action.busy} onClick={() => void save({ status: 'done' }, 'Done. The owner has been told.')}>
                {content ? 'Close without approval' : 'Mark as done'}
              </button>
            )}
            {works && (
              <button className={btn.secondary} disabled={!!action.busy} onClick={() => void save({}, 'Saved')}>
                Save
              </button>
            )}
            {mayCancel && (
              <button className={btn.danger} disabled={!!action.busy} onClick={() => setReason('')}>
                {order.paymentId ? 'Cancel and refund' : 'Cancel'}
              </button>
            )}
          </>
        ) : undefined
      }
    >
      <Feedback error={action.error} notice={action.notice} className="mb-4" />
      <dl className="mb-6">
        <Detail label="Status">
          <span className="flex gap-2 flex-wrap">
            <StatusPill status={status} label={label} />
            {order.test && <Tag tone="info">Test</Tag>}
          </span>
        </Detail>
        {order.dueAt && open && <Detail label="Due">{date(order.dueAt)}</Detail>}
        <Detail label="Price">{order.paymentId ? `${money(order.price)} before VAT, paid` : order.test ? 'Nothing, it’s a test' : `${money(order.price)}${order.per === 'month' ? ' a month' : ''}, not paid here`}</Detail>
        <Detail label="Ordered">
          {dateTime(order.createdAt)}
          {order.createdBy ? ` by ${order.createdBy.name} (${order.createdBy.email})` : ''}
        </Detail>
        {order.contactPhone && <Detail label="Call them on">{order.contactPhone}</Detail>}
        {business && (
          <Detail label="Shop">
            {[business.address, business.town, business.postcode].filter(Boolean).join(', ')}
            {business.phone ? ` · ${business.phone}` : ''}{' '}
            <Link href={`/takeaway/${business.slug}`} className={btn.link}>
              View listing
            </Link>
          </Detail>
        )}
        {order.offerId && (
          <Detail label="Deal">
            <Link href={`/offer/${order.offerId._id}`} className={btn.link}>
              {order.offerId.title}
            </Link>
          </Detail>
        )}
        {order.brief && (
          <Detail label="What they told us">
            <span className="whitespace-pre-wrap">{order.brief}</span>
          </Detail>
        )}
        {order.cancelReason && <Detail label="Why it was cancelled">{order.cancelReason}</Detail>}
        {order.refundDueAt && <Detail label="Refund">{order.refundedAt ? `Paid back ${dateTime(order.refundedAt)}` : 'Not through yet. We try again every hour.'}</Detail>}
      </dl>
      {content && <ContentWork order={order} onChanged={() => onChanged('in_progress')} />}
      {works && (
        <div className="flex flex-col gap-4">
          {!content && (
            <Field label="Link to the finished work" hint="The owner can open it from their add-ons page. It must start with https://">
              <input type="url" className={inputClass} value={resultUrl} onChange={(e) => setResultUrl(e.target.value)} placeholder="https://" />
            </Field>
          )}
          <Field label="Note for the team" hint="The owner never sees this">
            <textarea className={`${inputClass} min-h-24`} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
      )}
      <Modal
        open={reason !== null}
        onClose={() => setReason(null)}
        title={order.paymentId ? 'Cancel and refund in full?' : 'Cancel this request?'}
        footer={
          <>
            <button className={btn.secondary} onClick={() => setReason(null)}>
              Keep it
            </button>
            <button
              className={btn.danger}
              disabled={!!action.busy || (reason ?? '').trim().length < 3}
              onClick={async () => {
                const done = await action.run('cancel', () => api(`/admin/addons/orders/${order._id}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) }));
                setReason(null);
                if (done) {
                  await onChanged();
                  onClose();
                }
              }}
            >
              {order.paymentId ? 'Cancel and refund' : 'Cancel it'}
            </button>
          </>
        }
      >
        <Field label="Why? The owner reads this.">
          <input className={inputClass} maxLength={300} value={reason ?? ''} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </Modal>
    </Drawer>
  );
}

/** `openId`: the order open in the drawer. It stays open when the order moves to another tab, which `onMove` then shows. */
function Orders({ tab, openId, setOpenId, onMove }: { tab: Exclude<Tab, 'prices'>; openId: string | null; setOpenId: (id: string | null) => void; onMove: (tab: Tab) => void }) {
  const { data, error, reload } = useApi<{ items: Order[] }>(`/admin/addons/orders${qs({ kind: 'work', status: STATUSES[tab].join(',') })}`);
  const open = data?.items.find((o) => o._id === openId);
  const [now] = useState(() => new Date().toISOString());
  const changed = async (status?: AddonOrderStatus) => {
    if (status && !STATUSES[tab].includes(status)) onMove(status as Tab);
    else await reload();
  };
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <Spinner />;
  if (!data.items.length) return <EmptyState title={EMPTY[tab]} />;
  return (
    <>
      <Table>
        <thead className="bg-surface">
          <tr>
            <Th>Order</Th>
            <Th>Takeaway</Th>
            <Th>Price</Th>
            <Th>Ordered</Th>
            <Th>Status</Th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((o) => {
            const { status, label } = addonStatus(o, 'staff');
            const due = o.dueAt && (o.status === 'new' || o.status === 'in_progress') ? o.dueAt : null;
            return (
              <tr key={o._id} className="border-t border-line hover:bg-surface/60 cursor-pointer" onClick={() => setOpenId(o._id)}>
                <Td>
                  <button type="button" className="font-bold text-left cursor-pointer">
                    {o.name}
                  </button>
                  <div className="text-[12.5px] text-muted truncate max-w-xs">{o.offerId?.title ?? o.brief}</div>
                </Td>
                <Td>
                  <div className="font-semibold">{o.businessId?.name ?? 'Deleted business'}</div>
                  <div className="text-[12.5px] text-muted">{o.businessId?.town}</div>
                </Td>
                <Td>
                  {money(o.price)}
                  {o.per === 'month' ? ' a month' : ''}
                </Td>
                <Td className="text-[13px]">
                  {tab === 'new' ? timeAgo(o.createdAt) : date(o.createdAt)}
                  {due && <div className={due < now && o.review !== 'waiting' ? 'font-bold text-danger' : 'text-muted'}>Due {date(due, { day: 'numeric', month: 'short' })}</div>}
                </Td>
                <Td>
                  <span className="flex gap-1.5 flex-wrap">
                    <StatusPill status={status} label={label} />
                    {o.test && <Tag tone="info">Test</Tag>}
                  </span>
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      {open && <OrderDrawer key={open._id} order={open} onClose={() => setOpenId(null)} onChanged={changed} />}
    </>
  );
}

const amount = (value: string) => (value.trim() === '' ? null : Number(value));

function Prices() {
  const { data, error, reload } = useApi<{ products: Product[]; stripe: StripeMode }>('/admin/addons/products');
  const action = useAction();
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState({ name: '', description: '', price: '', cost: '', deliveryDays: '', testers: [] as TestTakeaway[], active: true });
  const edit = (p: Product) => {
    action.setError(null);
    setEditing(p);
    setForm({ name: p.name, description: p.description, price: String(p.price), cost: p.cost === undefined ? '' : String(p.cost), deliveryDays: String(p.deliveryDays ?? ''), testers: p.testBusinessIds ?? [], active: p.active });
  };
  const save = async () => {
    const body = {
      name: form.name,
      description: form.description,
      price: Number(form.price),
      cost: amount(form.cost),
      active: form.active,
      ...(isContent(editing!.key) ? { deliveryDays: amount(form.deliveryDays) ?? undefined, testBusinessIds: form.testers.map((t) => t._id) } : {}),
    };
    const saved = await action.run('save', () => api(`/admin/addons/products/${editing!.key}`, { method: 'PATCH', body: JSON.stringify(body) }), `${form.name} saved`);
    if (saved) {
      setEditing(null);
      await reload();
    }
  };
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <Spinner />;
  // The quiet-day alert is with the other products in Promotions
  const products = data.products.filter((p) => p.kind !== 'alert');
  const { stripe } = data;
  const content = !!editing && isContent(editing.key);
  return (
    <>
      {!editing && <Feedback error={action.error} notice={action.notice} className="mb-4" />}
      <Table>
        <thead className="bg-surface">
          <tr>
            <Th>Add-on</Th>
            <Th>Price</Th>
            <Th>Costs us</Th>
            <Th>Status</Th>
          </tr>
        </thead>
        <tbody>
          {products.map((p) => (
            <tr key={p.key} className="border-t border-line hover:bg-surface/60 cursor-pointer" onClick={() => edit(p)}>
              <Td>
                <button type="button" className="font-bold text-left cursor-pointer">
                  {p.name}
                </button>
                <div className="text-[12.5px] text-muted max-w-xl">{p.description}</div>
              </Td>
              <Td>
                {money(p.price)}
                {p.per === 'month' ? ' a month' : ''}
              </Td>
              <Td>{p.cost === undefined ? <span className="text-muted">Not set</span> : money(p.cost)}</Td>
              <Td>{!p.active ? <Tag>Off sale</Tag> : isContent(p.key) && stripe !== 'live' ? <Tag tone="bad">On, but Stripe isn’t connected</Tag> : <Tag tone="good">On sale</Tag>}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
      {editing && (
        <Modal
          open
          onClose={() => setEditing(null)}
          title={editing.name}
          footer={
            <>
              <button className={btn.secondary} onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button className={btn.primary} disabled={!!action.busy || !(Number(form.price) > 0)} onClick={() => void save()}>
                Save
              </button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            {action.error && <Alert tone="danger">{action.error}</Alert>}
            <Field label="Name">
              <input className={inputClass} maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="Description" hint="Owners read this">
              <textarea className={`${inputClass} min-h-24`} maxLength={300} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Price (£)">
                <input type="number" min={0.5} step={0.01} className={inputClass} value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
              </Field>
              <Field label="Costs us (£, before VAT)" hint="Video credits, printing, postage. The price must be higher than this.">
                <input type="number" min={0} step={0.01} className={inputClass} value={form.cost} onChange={(e) => setForm({ ...form, cost: e.target.value })} />
              </Field>
            </div>
            {content && (
              <Field label="Delivery time (working days)" hint="From payment to the first version. Owners see it before they pay.">
                <input type="number" min={1} max={60} step={1} className={inputClass} value={form.deliveryDays} onChange={(e) => setForm({ ...form, deliveryDays: e.target.value })} />
              </Field>
            )}
            <Toggle
              checked={form.active}
              disabled={content && !form.active && (stripe !== 'live' || !Number(form.deliveryDays))}
              onChange={(v) => setForm({ ...form, active: v })}
              label="On sale"
              hint={
                !content
                  ? undefined
                  : stripe !== 'live'
                    ? `${stripe === 'test' ? 'Stripe is on a test key. Connect a live key' : 'Connect Stripe'} in Settings before this goes on sale.`
                    : !Number(form.deliveryDays)
                      ? 'Enter the delivery time first.'
                      : 'Verified takeaways see it in Promote, in Add-ons and after they post an offer.'
              }
            />
            {content && (
              <TestTakeaways value={form.testers} onChange={(testers) => setForm({ ...form, testers })}>
                They can order this while it is off sale, to try it from start to finish. {stripe === 'test' ? 'They pay with a Stripe test card.' : 'They pay nothing.'}
              </TestTakeaways>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}

/** Orders and requests for the team to work through, and what each add-on costs. */
function Addons() {
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>('new');
  const [openId, setOpenId] = useState<string | null>(null);
  const tabs: { value: Tab; label: string }[] = [
    { value: 'new', label: 'To start' },
    { value: 'in_progress', label: 'In progress' },
    { value: 'done', label: 'Done' },
    { value: 'cancelled', label: 'Cancelled' },
    ...(can(user, 'promotions.manage') ? [{ value: 'prices' as const, label: 'Prices' }] : []),
  ];
  return (
    <AdminPage title="Add-ons" subtitle="What takeaways have ordered or asked about, for the team to do. Quiet-day alerts are in Promotions.">
      <div className="mb-5">
        <Tabs
          tabs={tabs}
          active={tab}
          onChange={(next) => {
            setOpenId(null);
            setTab(next);
          }}
          scroll
        />
      </div>
      {tab === 'prices' ? <Prices /> : <Orders key={tab} tab={tab} openId={openId} setOpenId={setOpenId} onMove={setTab} />}
    </AdminPage>
  );
}

export default function AdminAddonsPage() {
  return (
    <RequireCapability capability="admin.panel">
      <Addons />
    </RequireCapability>
  );
}
