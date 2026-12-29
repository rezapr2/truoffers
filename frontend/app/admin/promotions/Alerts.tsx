'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Alert, btn, Card, Detail, Drawer, EmptyState, Feedback, Field, inputClass, Modal, SectionTitle, Spinner, StatusPill, Tag, Toggle } from '@/components/ui';
import { addonStatus, type AddonOrder, type AddonOrderStatus } from '@/lib/addons';
import { api } from '@/lib/api';
import { can, useAuth } from '@/lib/auth-context';
import { dateTime, money, plural } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';
import { ListToolbar, qs, Table, Td, Th } from '../_components/admin-ui';
import { TakeawayPicker } from './Boosts';

/** The quiet-day alert as the Promotions page edits it. It is an add-on (backend src/addons), not a booked promotion. */
interface AlertProduct {
  name: string;
  description: string;
  price: number;
  minReach?: number;
  perWeek?: number;
  approvalRequired?: boolean;
  testBusinessIds?: { _id: string; name: string; verificationLevel?: number }[];
  active: boolean;
}
interface AlertSettings {
  product: AlertProduct;
  stripe: 'live' | 'test' | null;
}

interface AlertOrder extends AddonOrder {
  businessId?: { _id: string; name: string; slug: string; town?: string } | null;
  createdBy?: { name: string; email: string } | null;
  paymentId?: string;
}

interface Audience {
  total: number;
  new7d: number;
  unconfirmed: number;
  areas: { area: string | null; people: number; new7d: number }[];
}

const STATUSES: { value: AddonOrderStatus; label: string }[] = [
  { value: 'pending_approval', label: 'Waiting for approval' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'sending', label: 'Going out' },
  { value: 'done', label: 'Sent' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'pending_payment', label: 'Not paid' },
];

export function AlertProductCard({ manage }: { manage: boolean }) {
  const { data, error, reload } = useApi<AlertSettings>('/admin/addons/alert');
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <Spinner />;
  return <AlertProductForm key={JSON.stringify(data)} settings={data} manage={manage} onSaved={reload} />;
}

function AlertProductForm({ settings: { product, stripe }, manage, onSaved }: { settings: AlertSettings; manage: boolean; onSaved: () => Promise<void> }) {
  const saved = {
    name: product.name,
    description: product.description,
    price: String(product.price),
    minReach: String(product.minReach ?? ''),
    perWeek: String(product.perWeek ?? ''),
    approvalRequired: !!product.approvalRequired,
    testers: product.testBusinessIds ?? [],
    active: product.active,
  };
  const [form, setForm] = useState(saved);
  const [adding, setAdding] = useState(false);
  const action = useAction();
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });

  const save = async () => {
    const { testers, price, minReach, perWeek, ...rest } = form;
    const body = { ...rest, price: Number(price), minReach: Number(minReach), perWeek: Number(perWeek), testBusinessIds: testers.map((b) => b._id) };
    if (await action.run('save', () => api('/admin/addons/products/quiet_day_alert', { method: 'PATCH', body: JSON.stringify(body) }), 'Saved')) await onSaved();
  };

  return (
    <Card>
      <div className="flex items-start gap-3 mb-4">
        <div className="flex-1">
          <div className="font-display text-lg font-extrabold">{product.name}</div>
          <div className="text-[12.5px] text-muted">Per alert, to customers near the takeaway who said yes</div>
        </div>
        {product.active ? stripe === 'live' ? <Tag tone="good">On sale</Tag> : <Tag tone="bad">On, but Stripe isn’t connected</Tag> : <Tag>Off</Tag>}
      </div>
      <fieldset disabled={!manage} className="flex flex-col gap-4">
        <Field label="Name">
          <input className={inputClass} maxLength={60} value={form.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Description">
          <textarea className={`${inputClass} min-h-20`} maxLength={300} value={form.description} onChange={(e) => set({ description: e.target.value })} />
        </Field>
        <div className="grid sm:grid-cols-3 gap-3">
          <Field label="Price (£)" hint="Per alert, ex VAT">
            <input type="number" min={0.5} step={0.01} className={inputClass} value={form.price} onChange={(e) => set({ price: e.target.value })} />
          </Field>
          <Field label="Min customers" hint="Not sold or sent to fewer">
            <input type="number" min={1} step={1} className={inputClass} value={form.minReach} onChange={(e) => set({ minReach: e.target.value })} />
          </Field>
          <Field label="Max a week" hint="Per customer, from all takeaways">
            <input type="number" min={1} max={7} step={1} className={inputClass} value={form.perWeek} onChange={(e) => set({ perWeek: e.target.value })} />
          </Field>
        </div>
        {Number(form.perWeek) > Number(saved.perWeek) && (
          <Alert tone="info">Customers who already said yes agreed to at most {saved.perWeek} a week, so that stays their limit. New customers are asked about {form.perWeek}.</Alert>
        )}
        <Toggle checked={form.approvalRequired} onChange={(v) => set({ approvalRequired: v })} label="Needs approval" hint="Each alert waits for an admin before it goes out." />
        <Toggle
          checked={form.active}
          disabled={!manage || (!form.active && stripe !== 'live')}
          onChange={(v) => set({ active: v })}
          label="On sale"
          hint={
            stripe === 'live'
              ? 'Verified takeaways can buy it from Add-ons in their dashboard.'
              : `${stripe === 'test' ? 'Stripe is on a test key. Connect a live key' : 'Connect Stripe'} in Settings before this goes on sale.`
          }
        />
        <div>
          <div className="text-sm font-extrabold">Test takeaways</div>
          <p className="text-[12.5px] text-muted mt-0.5 mb-2">
            They can book, send and see results even while this is off sale. {stripe === 'test' ? 'They pay with a Stripe test card.' : 'They pay nothing.'} Only their own team and our staff who turned on deal alerts get anything, never a customer.
          </p>
          <div className="flex flex-wrap gap-2">
            {form.testers.map((b) => (
              <button key={b._id} type="button" className={btn.small} aria-label={`Remove ${b.name}`} onClick={() => set({ testers: form.testers.filter((t) => t._id !== b._id) })}>
                {b.name} ✕
              </button>
            ))}
            <button type="button" className={btn.small} onClick={() => setAdding(true)}>
              + Add a takeaway
            </button>
          </div>
          {form.testers.some((b) => (b.verificationLevel ?? 2) < 2) && <p className="text-[12.5px] font-bold text-danger mt-2">A test takeaway has to be verified too.</p>}
        </div>
      </fieldset>
      <Feedback error={action.error} notice={action.notice} className="mt-4" />
      {manage && (
        <button className={`${btn.primary} mt-4`} disabled={!dirty || !!action.busy || !(Number(form.price) > 0) || !(Number(form.minReach) > 0) || !(Number(form.perWeek) > 0)} onClick={() => void save()}>
          Save
        </button>
      )}
      <Modal open={adding} onClose={() => setAdding(false)} title="Add a test takeaway">
        <TakeawayPicker
          onPick={(b) => {
            if (!form.testers.some((t) => t._id === b._id)) set({ testers: [...form.testers, { _id: b._id, name: b.name }] });
            setAdding(false);
          }}
        />
      </Modal>
    </Card>
  );
}

function AlertDrawer({ order, onClose, onChanged }: { order: AlertOrder; onClose: () => void; onChanged: () => Promise<void> }) {
  const { user } = useAuth();
  const action = useAction();
  const [reason, setReason] = useState<string | null>(null);
  const waiting = order.status === 'pending_approval';
  const open = waiting || order.status === 'scheduled' || order.status === 'sending';
  const mayStop = open && can(user, order.paymentId ? 'billing.manage' : 'business.edit');
  const mayApprove = waiting && can(user, 'promotions.manage');
  const { status, label } = addonStatus(order);
  const shop = order.businessId;
  const stop = order.paymentId ? 'Stop and refund' : 'Stop it';

  return (
    <Drawer
      open
      onClose={onClose}
      title={order.name}
      subtitle={shop ? `${shop.name}${shop.town ? `, ${shop.town}` : ''}` : 'Deleted business'}
      footer={
        mayApprove || mayStop ? (
          <>
            {mayApprove && (
              <button
                className={btn.primary}
                disabled={!!action.busy}
                onClick={async () => {
                  if (await action.run('approve', () => api(`/admin/addons/orders/${order._id}/approve`, { method: 'POST' }), 'Approved. The owner has been told.')) await onChanged();
                }}
              >
                Approve
              </button>
            )}
            {mayStop && (
              <button className={btn.danger} disabled={!!action.busy} onClick={() => setReason('')}>
                {stop}
              </button>
            )}
          </>
        ) : undefined
      }
    >
      <Feedback error={action.error} notice={action.notice} className="mb-4" />
      <div className="bg-surface rounded-2xl p-4 mb-5">
        <div className="text-[12px] font-bold text-muted mb-2">What customers see</div>
        <div className="text-sm font-extrabold">
          {order.offerId?.displayLabel || 'A deal'} at {shop?.name}
        </div>
        <div className="text-sm text-ink-soft wrap-anywhere">{order.offerId?.title} · Promoted, near you</div>
      </div>
      <dl>
        <Detail label="Status">
          <span className="flex gap-2 flex-wrap">
            <StatusPill status={status} label={order.status === 'done' ? 'Sent' : label} />
            {order.test && <Tag tone="info">Test</Tag>}
          </span>
        </Detail>
        {order.sendAt && <Detail label="Goes out">{waiting && new Date(order.sendAt) < new Date() ? 'As soon as it’s approved' : dateTime(order.sendAt)}</Detail>}
        <Detail label="Sent to">{order.test ? 'The takeaway’s team and our staff only' : order.area ? `Customers in ${order.area}` : 'All customers nearby'}</Detail>
        <Detail label="Price">{order.paymentId ? `${money(order.price)} before VAT, paid` : order.test ? 'Nothing, it’s a test' : `${money(order.price)}, not paid`}</Detail>
        <Detail label="Booked">
          {dateTime(order.createdAt)}
          {order.createdBy ? ` by ${order.createdBy.name} (${order.createdBy.email})` : ''}
        </Detail>
        {shop && order.offerId && (
          <Detail label="Check">
            <Link href={`/offer/${order.offerId._id}`} className={btn.link}>
              The deal
            </Link>{' '}
            ·{' '}
            <Link href={`/takeaway/${shop.slug}`} className={btn.link}>
              The takeaway
            </Link>
          </Detail>
        )}
        {order.results && (
          <>
            <Detail label="Reached">
              {plural(order.sentPush + order.sentEmail, 'person', 'people')} of {order.audience}: {order.sentPush} by notification, {order.sentEmail} by email
            </Detail>
            <Detail label="Opened">{order.results.opened}</Detail>
            <Detail label="Order taps">{order.results.orderClicks}</Detail>
            <Detail label="Call taps">{order.results.callClicks}</Detail>
          </>
        )}
        {order.cancelReason && <Detail label="Why it was stopped">{order.cancelReason}</Detail>}
        {order.refundDueAt && <Detail label="Refund">{order.refundedAt ? `Paid back ${dateTime(order.refundedAt)}` : 'Not through yet. We try again every hour.'}</Detail>}
      </dl>
      <Modal
        open={reason !== null}
        onClose={() => setReason(null)}
        title={order.paymentId ? 'Stop this alert and refund it in full?' : 'Stop this alert?'}
        footer={
          <>
            <button className={btn.secondary} onClick={() => setReason(null)}>
              Keep it
            </button>
            <button
              className={btn.danger}
              disabled={!!action.busy || (reason ?? '').trim().length < 3}
              onClick={async () => {
                const done = await action.run('stop', () => api(`/admin/addons/orders/${order._id}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) }), 'Stopped. The owner has been told.');
                setReason(null);
                if (done) await onChanged();
              }}
            >
              {stop}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {order.status === 'sending' && <Alert tone="warning">It is going out now. The people it is being sent to this moment may still get it; nobody after them will.</Alert>}
          <Field label="Why? The owner reads this.">
            <input className={inputClass} maxLength={300} value={reason ?? ''} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </div>
      </Modal>
    </Drawer>
  );
}

function AlertOrders() {
  const [filters, setFilters] = useState({ status: '' });
  const { data, error, reload } = useApi<{ items: AlertOrder[] }>(`/admin/addons/orders${qs({ kind: 'alert', ...filters })}`);
  const [openId, setOpenId] = useState<string | null>(null);
  // Kept while the list reloads without it, e.g. filtered by "Waiting for approval" and just approved
  const [opened, setOpened] = useState<AlertOrder | null>(null);
  const open = data?.items.find((o) => o._id === openId) ?? (openId ? opened : null);
  if (error) return <Alert tone="danger">{error}</Alert>;
  return (
    <>
      <ListToolbar filters={[{ key: 'status', label: 'Status', options: STATUSES }]} values={filters} onFilter={(_, v) => setFilters({ status: v })} />
      {!data ? (
        <Spinner />
      ) : !data.items.length ? (
        <EmptyState title={filters.status ? 'No alerts like that' : 'No alerts booked yet'} />
      ) : (
        <Table minWidth={860}>
          <thead className="bg-surface">
            <tr>
              <Th>Takeaway & deal</Th>
              <Th>Goes out</Th>
              <Th>Where</Th>
              <Th>Sent</Th>
              <Th>Opened</Th>
              <Th>Order / call</Th>
              <Th>Status</Th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((o) => {
              const { status, label } = addonStatus(o);
              return (
                <tr
                  key={o._id}
                  className="border-t border-line hover:bg-surface/60 cursor-pointer"
                  onClick={() => {
                    setOpened(o);
                    setOpenId(o._id);
                  }}
                >
                  <Td>
                    <button type="button" className="font-bold text-left cursor-pointer">
                      {o.businessId?.name ?? 'Deleted business'}
                    </button>
                    <div className="text-[12.5px] text-muted truncate max-w-xs">{o.offerId?.title}</div>
                  </Td>
                  <Td className="text-[13px] whitespace-nowrap">{o.sendAt && dateTime(o.sendAt)}</Td>
                  <Td>{o.test ? <Tag tone="info">Test</Tag> : (o.area ?? 'Nearby')}</Td>
                  <Td>{o.results ? o.sentPush + o.sentEmail : <span className="text-muted">—</span>}</Td>
                  <Td>{o.results?.opened ?? <span className="text-muted">—</span>}</Td>
                  <Td>{o.results ? `${o.results.orderClicks} / ${o.results.callClicks}` : <span className="text-muted">—</span>}</Td>
                  <Td>
                    <StatusPill status={status} label={o.status === 'done' ? 'Sent' : label} />
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
      {open && <AlertDrawer key={open._id} order={open} onClose={() => setOpenId(null)} onChanged={reload} />}
    </>
  );
}

/** How many customers said yes, by postcode district: where an alert could be sold. */
function OptedIn() {
  const { data, error } = useApi<Audience>('/admin/addons/alert-audience');
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <Spinner />;
  return (
    <>
      <p className="text-sm text-muted mb-4">
        <strong className="text-ink">{plural(data.total, 'customer')}</strong> said yes to alerts about deals near them, {data.new7d} of them in the last 7 days.
        {data.unconfirmed > 0 && ` ${data.unconfirmed} more said yes but haven’t confirmed their email, so they get nothing yet.`}
      </p>
      {data.areas.length > 0 && (
        <Table minWidth={420}>
          <thead className="bg-surface">
            <tr>
              <Th>Area</Th>
              <Th>Customers</Th>
              <Th>New in 7 days</Th>
            </tr>
          </thead>
          <tbody>
            {data.areas.map((a) => (
              <tr key={a.area ?? ''} className="border-t border-line">
                <Td className="font-bold">{a.area ?? 'Area not known'}</Td>
                <Td>{a.people}</Td>
                <Td>{a.new7d}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}

export default function Alerts() {
  return (
    <div className="flex flex-col gap-10">
      <section>
        <AlertOrders />
      </section>
      <section>
        <SectionTitle>Customers who said yes, by area</SectionTitle>
        <OptedIn />
      </section>
    </div>
  );
}
