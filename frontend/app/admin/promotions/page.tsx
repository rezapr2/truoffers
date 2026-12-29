'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { btn, Card, EmptyState, Feedback, Field, inputClass, Spinner, StatusPill, Tabs, Tag, Toggle } from '@/components/ui';
import { PlusIcon } from '@/components/icons';
import { api } from '@/lib/api';
import { can, useAuth } from '@/lib/auth-context';
import { useAction, useApi } from '@/lib/hooks';
import { date, dateTime, humanise, money } from '@/lib/format';
import type { Boost, PromotionBooking, PromotionPrice, PromotionProduct } from '@/lib/types';
import { AdminPage, ListToolbar, qs, Table, Td, Th } from '../_components/admin-ui';
import Alerts, { AlertProductCard } from './Alerts';
import Boosts, { BoostModal, type BoostDraft } from './Boosts';

const TABS = [
  { value: 'boosts', label: 'Boosts' },
  { value: 'bookings', label: 'Paid bookings' },
  { value: 'calendar', label: 'Calendar' },
  { value: 'alerts', label: 'Nearby alerts' },
  { value: 'products', label: 'Products & prices' },
] as const;
type Tab = (typeof TABS)[number]['value'];

const SCOPE_LABELS: Record<string, string> = { area: 'Per postcode area', category_city: 'Per category and city', site: 'Site-wide' };
const UNIT_LABELS: Record<string, string> = { day: 'day', week: 'week', deal: 'deal' };

function scopeText(b: PromotionBooking) {
  const parts = [b.scope.area, typeof b.scope.categoryId === 'object' ? b.scope.categoryId?.name : undefined, b.scope.city ? humanise(b.scope.city) : undefined].filter(Boolean);
  return parts.join(' · ') || 'Site-wide';
}

function Bookings({ products, manage }: { products: PromotionProduct[]; manage: boolean }) {
  const [filters, setFilters] = useState({ product: '', status: '' });
  const { data, error, reload } = useApi<PromotionBooking[]>(`/admin/promotions/bookings${qs(filters)}`);
  const action = useAction();

  const act = async (b: PromotionBooking, kind: 'approve' | 'reject' | 'cancel') => {
    let note: string | undefined;
    if (kind !== 'approve') {
      const answer = window.prompt(kind === 'reject' ? 'Why is this booking rejected? The business is told and refunded.' : 'Why is this promotion being cancelled?');
      if (answer === null) return;
      note = answer || undefined;
    }
    const call =
      kind === 'approve'
        ? () => api(`/admin/promotions/bookings/${b._id}/approve`, { method: 'POST' })
        : kind === 'reject'
          ? () => api(`/admin/promotions/bookings/${b._id}/reject`, { method: 'POST', body: JSON.stringify({ note }) })
          : () => api(`/admin/promotions/bookings/${b._id}`, { method: 'DELETE', body: JSON.stringify({ note }) });
    await action.run(b._id, call, kind === 'approve' ? 'Approved' : kind === 'reject' ? 'Rejected' : 'Cancelled');
    await reload();
  };

  return (
    <>
      <ListToolbar
        filters={[
          { key: 'product', label: 'Product', options: products.map((p) => ({ value: p.key, label: p.name })) },
          { key: 'status', label: 'Status', options: ['pending_approval', 'pending_payment', 'scheduled', 'active', 'ended', 'cancelled', 'rejected'].map((s) => ({ value: s, label: humanise(s) })) },
        ]}
        values={filters}
        onFilter={(k, v) => setFilters({ ...filters, [k]: v })}
      />
      <Feedback error={action.error ?? error} notice={action.notice} className="mb-4" />
      {!data ? (
        <Spinner />
      ) : data.length === 0 ? (
        <EmptyState title="No bookings" />
      ) : (
        <Table minWidth={980}>
          <thead className="bg-surface">
            <tr>
              <Th>Product</Th>
              <Th>Business & offer</Th>
              <Th>Where</Th>
              <Th>When</Th>
              <Th>Price</Th>
              <Th>Status</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {data.map((b) => {
              const biz = typeof b.businessId === 'object' ? b.businessId : null;
              const offer = typeof b.offerId === 'object' ? b.offerId : null;
              return (
                <tr key={b._id} className="border-t border-line">
                  <Td className="font-bold">{products.find((p) => p.key === b.productKey)?.name ?? humanise(b.productKey)}</Td>
                  <Td>
                    {biz && (
                      <Link href={`/admin/businesses?open=${biz._id}`} className="font-bold hover:text-primary">
                        {biz.name}
                      </Link>
                    )}
                    <div className="text-[12.5px] text-muted">{offer?.title}</div>
                  </Td>
                  <Td className="text-[13px]">{scopeText(b)}</Td>
                  <Td className="text-[13px] whitespace-nowrap">
                    {dateTime(b.startsAt)}
                    <div className="text-muted">to {dateTime(b.endsAt)}</div>
                  </Td>
                  <Td>
                    {b.source === 'purchase' ? money(b.price) : <Tag tone="info">{b.source === 'admin_grant' ? 'Granted' : 'Plan credit'}</Tag>}
                  </Td>
                  <Td>
                    <StatusPill status={b.status} />
                  </Td>
                  <Td>
                    {manage && (
                      <div className="flex gap-2 justify-end">
                        {b.status === 'pending_approval' && (
                          <>
                            <button className={btn.smallPrimary} disabled={!!action.busy} onClick={() => act(b, 'approve')}>
                              Approve
                            </button>
                            <button className={btn.smallDanger} disabled={!!action.busy} onClick={() => act(b, 'reject')}>
                              Reject
                            </button>
                          </>
                        )}
                        {['scheduled', 'active'].includes(b.status) && (
                          <button className={btn.smallDanger} disabled={!!action.busy} onClick={() => act(b, 'cancel')}>
                            Cancel
                          </button>
                        )}
                      </div>
                    )}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </>
  );
}

interface Calendar {
  products: { key: string; name: string; slots: number; scope: string }[];
  days: { date: string; counts: Record<string, number> }[];
}

function CalendarView() {
  const { data, error } = useApi<Calendar>('/admin/promotions/calendar');
  if (error) return <Feedback error={error} />;
  if (!data) return <Spinner />;
  return (
    <>
      <p className="text-sm text-muted mb-4">
        Booked promotions per day for the next five weeks, across every area. Slots are per area (top of search), per category and city (category feature) or
        site-wide.
      </p>
      <Table minWidth={760}>
        <thead className="bg-surface">
          <tr>
            <Th>Day</Th>
            {data.products.map((p) => (
              <Th key={p.key}>
                {p.name}
                <div className="normal-case font-bold tracking-normal">
                  {p.slots} slot{p.slots === 1 ? '' : 's'} · {SCOPE_LABELS[p.scope]?.toLowerCase()}
                </div>
              </Th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.days.map((d) => (
            <tr key={d.date} className="border-t border-line">
              <Td className="font-bold whitespace-nowrap">{date(d.date, { weekday: 'short', day: 'numeric', month: 'short' })}</Td>
              {data.products.map((p) => {
                const n = d.counts[p.key] ?? 0;
                const full = p.scope === 'site' && n >= p.slots;
                return (
                  <Td key={p.key}>
                    {n ? <Tag tone={full ? 'bad' : 'info'}>{n} booked</Tag> : <span className="text-muted">—</span>}
                  </Td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </Table>
    </>
  );
}

function ProductCard({ product, manage, onSaved }: { product: PromotionProduct; manage: boolean; onSaved: () => void }) {
  const [form, setForm] = useState(product);
  const action = useAction();
  const dirty = JSON.stringify(form) !== JSON.stringify(product);
  const setPrice = (i: number, patch: Partial<PromotionPrice>) => setForm({ ...form, prices: form.prices.map((p, j) => (j === i ? { ...p, ...patch } : p)) });

  const save = async () => {
    const { name, description, prices, slots, maxActivePerBusiness, approvalRequired, minVerificationLevel, active, sortOrder } = form;
    const r = await action.run('save', () =>
      api(`/admin/promotions/products/${product.key}`, {
        method: 'PATCH',
        body: JSON.stringify({ name, description, prices: prices.map((p) => ({ unit: p.unit, price: Number(p.price), hours: Number(p.hours) })), slots, maxActivePerBusiness, approvalRequired, minVerificationLevel, active, sortOrder }),
      }),
      'Saved',
    );
    if (r !== undefined) onSaved();
  };

  return (
    <Card>
      <div className="flex items-start gap-3 mb-4">
        <div className="flex-1">
          <div className="font-display text-lg font-extrabold">{product.name}</div>
          <div className="text-[12.5px] text-muted">{SCOPE_LABELS[product.scope]}</div>
        </div>
        {product.active ? <Tag tone="good">On sale</Tag> : <Tag>Off</Tag>}
      </div>
      <fieldset disabled={!manage} className="flex flex-col gap-4">
        <Field label="Name">
          <input className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label="Description">
          <input className={inputClass} value={form.description ?? ''} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </Field>
        <div>
          <div className="text-sm font-extrabold mb-2">Prices (ex VAT)</div>
          <div className="flex flex-col gap-2">
            {form.prices.map((p, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2 items-center">
                <select className={inputClass} value={p.unit} onChange={(e) => setPrice(i, { unit: e.target.value as PromotionPrice['unit'] })} aria-label="Unit">
                  {Object.entries(UNIT_LABELS).map(([v, l]) => (
                    <option key={v} value={v}>
                      Per {l}
                    </option>
                  ))}
                </select>
                <input type="number" min={0} step={0.01} className={inputClass} value={p.price} onChange={(e) => setPrice(i, { price: Number(e.target.value) })} aria-label="Price" />
                <input type="number" min={1} className={inputClass} value={p.hours} onChange={(e) => setPrice(i, { hours: Number(e.target.value) })} aria-label="Hours" title="Length in hours" />
                <button type="button" className={btn.small} disabled={form.prices.length <= 1} onClick={() => setForm({ ...form, prices: form.prices.filter((_, j) => j !== i) })}>
                  ✕
                </button>
              </div>
            ))}
            <p className="text-[12px] text-muted">Unit · price (£) · length in hours</p>
            {form.prices.length < 4 && (
              <button type="button" className={`${btn.link} text-sm self-start`} onClick={() => setForm({ ...form, prices: [...form.prices, { unit: 'day', price: 0, hours: 24 }] })}>
                + Add a price
              </button>
            )}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Slots">
            <input type="number" min={0} className={inputClass} value={form.slots} onChange={(e) => setForm({ ...form, slots: Number(e.target.value) })} />
          </Field>
          <Field label="Max per business">
            <input type="number" min={1} className={inputClass} value={form.maxActivePerBusiness} onChange={(e) => setForm({ ...form, maxActivePerBusiness: Number(e.target.value) })} />
          </Field>
          <Field label="Min level">
            <input type="number" min={0} max={3} className={inputClass} value={form.minVerificationLevel} onChange={(e) => setForm({ ...form, minVerificationLevel: Number(e.target.value) })} />
          </Field>
        </div>
        <Toggle checked={form.approvalRequired} onChange={(v) => setForm({ ...form, approvalRequired: v })} label="Needs approval" hint="Bookings wait for an admin before they start." />
        <Toggle checked={form.active} onChange={(v) => setForm({ ...form, active: v })} label="On sale" />
      </fieldset>
      <Feedback error={action.error} notice={action.notice} className="mt-4" />
      {manage && (
        <button className={`${btn.primary} mt-4`} disabled={!dirty || !!action.busy} onClick={save}>
          Save
        </button>
      )}
    </Card>
  );
}

function Promotions() {
  const { user } = useAuth();
  const manage = can(user, 'promotions.manage');
  const params = useSearchParams();
  // "Boost" on a takeaway's or an offer's admin page opens the form here, filled in
  const [asked, setAsked] = useState(params.get('boost'));
  const linked = useApi<{ business: Omit<NonNullable<Boost['businessId']>, 'categories'> & { categories: { _id: string }[] } }>(asked && manage ? `/admin/businesses/${asked}` : null);
  // The overview links straight to the alerts
  const [tab, setTab] = useState<Tab>(params.get('tab') === 'alerts' ? 'alerts' : 'boosts');
  const [chosen, setDraft] = useState<BoostDraft | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const products = useApi<PromotionProduct[]>('/admin/promotions/products');
  const draft =
    chosen ??
    (asked && linked.data ? { business: { ...linked.data.business, categories: linked.data.business.categories.map((c) => c._id) }, offerId: params.get('offer') ?? undefined } : null);

  const open = (next: BoostDraft) => {
    setNotice(null);
    setDraft(next);
  };
  const close = () => {
    setDraft(null);
    if (asked) {
      setAsked(null);
      window.history.replaceState(null, '', '/admin/promotions');
    }
  };

  return (
    <AdminPage
      title="Promotions"
      subtitle="Who comes first, and where. Always labelled “Promoted” on the site."
      actions={
        manage && (
          <button className={btn.primary} onClick={() => open({})}>
            <PlusIcon className="w-4 h-4" /> Boost a takeaway
          </button>
        )
      }
    >
      <div className="mb-5">
        <Tabs tabs={TABS} active={tab} onChange={setTab} />
      </div>
      <Feedback error={products.error ?? linked.error} notice={notice} className="mb-4" />
      {tab === 'boosts' ? (
        <Boosts key={version} manage={manage} onOpen={open} />
      ) : tab === 'alerts' ? (
        <Alerts />
      ) : !products.data ? (
        <Spinner />
      ) : tab === 'bookings' ? (
        <Bookings products={products.data} manage={manage} />
      ) : tab === 'calendar' ? (
        <CalendarView />
      ) : (
        <div className="grid lg:grid-cols-2 gap-6">
          {products.data.map((p) => (
            <ProductCard key={JSON.stringify(p)} product={p} manage={manage} onSaved={() => void products.reload()} />
          ))}
          <AlertProductCard manage={manage} />
        </div>
      )}
      {draft && manage && (
        <BoostModal
          draft={draft}
          onClose={close}
          onDone={(message) => {
            close();
            setTab('boosts');
            setNotice(message);
            setVersion((v) => v + 1);
          }}
        />
      )}
    </AdminPage>
  );
}

export default function AdminPromotionsPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Promotions />
    </Suspense>
  );
}
