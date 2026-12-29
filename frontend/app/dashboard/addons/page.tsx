'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Alert, btn, Card, EmptyState, Feedback, Field, inputClass, Modal, SectionTitle, Spinner, StatusPill, Tag } from '@/components/ui';
import { addonStatus, type AddonOrder, type AddonPrice, type AddonProduct, type AddonsOverview, type AlertReach, type OrderingNeed } from '@/lib/addons';
import { api } from '@/lib/api';
import { useBusiness } from '@/lib/business-context';
import { ukDateInputValue, ukDateTime, ukTimeInputValue } from '@/lib/dates';
import { date, dateTime, money, plural } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';
import { DashboardPage, List, ListRow, OwnerOnly } from '../_components/shared';

interface Ordered {
  mode: 'stripe' | 'mock' | 'enquiry' | 'test';
  url?: string;
}

type Order = (body: Record<string, unknown>, done: string) => Promise<boolean>;

const priceLabel = (price: AddonPrice) => (price.inclusive ? `${money(price.total)} including VAT` : `${money(price.amount)}${price.vat ? ' + VAT' : ''}`);
const PER: Record<string, string> = { alert: 'each', 'one-off': 'one-off', month: 'a month' };
const hour = (h: number) => `${h > 12 ? h - 12 : h}${h < 12 ? 'am' : 'pm'}`;

/** What to ask for when each one is ordered. */
const BRIEFS: Partial<Record<AddonProduct['key'], { label: string; placeholder: string }>> = {
  ordering_website: { label: 'Anything we should know? (optional)', placeholder: 'For example, how you take orders now' },
  done_for_you: { label: 'What should we add?', placeholder: 'Where to find your menu and photos, and the offers you’d like to start with' },
  social_post: { label: 'What should the post be about?', placeholder: 'For example, our new burger, or 20% off on Tuesdays' },
  promo_video: { label: 'What should the video show?', placeholder: 'For example, our wood-fired pizzas and the Tuesday deal' },
};

/** Where the form starts: straight away, unless it's too late or too early to send now; and today at 5pm, or tomorrow once that's gone. */
const TEATIME = '17:00';
function startAt(alert: AddonsOverview['alert']): { when: 'now' | 'later'; day: string } {
  const now = new Date();
  const time = ukTimeInputValue(now);
  const hourNow = Number(time.slice(0, 2));
  return {
    when: hourNow >= alert.fromHour && hourNow < alert.untilHour ? 'now' : 'later',
    day: ukDateInputValue(time < TEATIME ? now : new Date(now.getTime() + 86_400_000)),
  };
}

/** Pick a deal, an area and a time, see it as customers will and how many it could reach, and pay. */
function QuietDayAlert({ product, data, takeaway, order, busy }: { product: AddonProduct; data: AddonsOverview; takeaway: { _id: string; name: string }; order: Order; busy: boolean }) {
  const { alert, offers, business } = data;
  const [offerId, setOfferId] = useState(offers[0]?._id ?? '');
  const [start] = useState(() => startAt(alert));
  const [when, setWhen] = useState(start.when);
  const [day, setDay] = useState(start.day);
  const [time, setTime] = useState(TEATIME);
  const [area, setArea] = useState('');
  const [lastDay] = useState(() => ukDateInputValue(new Date(Date.now() + (alert.bookAheadDays - 1) * 86_400_000)));
  const sendAt = when === 'later' && day ? ukDateTime(day, time).toISOString() : undefined;
  // For everywhere nearby and each area at once. Also says when the time isn't one we send at
  const { data: nearby, error } = useApi<AlertReach>(`/businesses/${takeaway._id}/addons/reach${sendAt ? `?sendAt=${encodeURIComponent(sendAt)}` : ''}`);
  const picked = nearby?.areas.find((a) => a.area === area);
  const reach = nearby && (area ? { enough: !!picked, reach: picked?.reach ?? null } : nearby);
  const offer = offers.find((o) => o._id === offerId);
  const times = Array.from({ length: (alert.untilHour - alert.fromHour) * 2 }, (_, i) => `${String(alert.fromHour + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
  const ready = business.verified && business.live && !!offer && !!reach?.enough && !error;

  return (
    <Card>
      <div className="flex items-start justify-between gap-4 flex-wrap mb-5">
        <div className="flex-1 min-w-[240px]">
          <h2 className="font-display text-xl font-extrabold">{product.name}</h2>
          <p className="text-sm text-muted mt-1">{product.description}</p>
        </div>
        <div className="font-display text-lg font-extrabold">
          {priceLabel(product.price)} <span className="text-sm text-muted font-semibold">{PER[product.per] ?? product.per}</span>
        </div>
      </div>
      {alert.test && (
        <Alert tone="info" className="mb-5" title="Test mode">
          Book, send and see results as a takeaway will. It costs you nothing, and only your own team and TruOffers staff who turned on deal alerts can get it.
        </Alert>
      )}
      {offers.length === 0 ? (
        <EmptyState title="Post a deal first" action={<Link href="/dashboard/offers/new" className={btn.primary}>Post an offer</Link>}>
          An alert sends one of your live offers.
        </EmptyState>
      ) : (
        <div className="grid @3xl:grid-cols-2 gap-6">
          <div className="flex flex-col gap-4 min-w-0">
            <Field label="Deal to send">
              <select className={inputClass} value={offerId} onChange={(e) => setOfferId(e.target.value)}>
                {offers.map((o) => (
                  <option key={o._id} value={o._id}>
                    {o.title}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Who to send it to"
              hint={nearby && nearby.enough && nearby.ownArea && !nearby.areas.some((a) => a.area === nearby.ownArea) ? `Too few people in ${nearby.ownArea} have asked for deals to pick it on its own yet.` : undefined}
            >
              <select className={inputClass} value={area} onChange={(e) => setArea(e.target.value)}>
                <option value="">
                  Everyone within {alert.radiusMiles} miles{nearby?.reach ? ` (${nearby.reach})` : ''}
                </option>
                {nearby?.areas.map((a) => (
                  <option key={a.area} value={a.area}>
                    Only {a.area} ({a.reach})
                  </option>
                ))}
                {area && nearby && !picked && <option value={area}>Only {area}</option>}
              </select>
            </Field>
            <Field label="When">
              <select className={inputClass} value={when} onChange={(e) => setWhen(e.target.value as 'now' | 'later')}>
                <option value="now">{alert.approval ? 'As soon as it’s approved' : 'As soon as I’ve paid'}</option>
                <option value="later">At a time I choose</option>
              </select>
            </Field>
            {when === 'later' && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Day">
                  <input type="date" className={inputClass} min={ukDateInputValue(new Date())} max={lastDay} value={day} onChange={(e) => setDay(e.target.value)} />
                </Field>
                <Field label="Time">
                  <select className={inputClass} value={time} onChange={(e) => setTime(e.target.value)}>
                    {times.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </Field>
              </div>
            )}
          </div>
          <div className="flex flex-col gap-4 min-w-0">
            <div className="bg-surface rounded-2xl p-4">
              <div className="text-[12px] font-bold text-muted mb-2">What customers see</div>
              <div className="text-sm font-extrabold">
                {offer?.displayLabel || 'A deal'} at {takeaway.name}
              </div>
              <div className="text-sm text-ink-soft wrap-anywhere">{offer?.title} · Promoted, near you</div>
            </div>
            {error ? (
              <Alert tone="warning">{error}</Alert>
            ) : !reach ? (
              <p className="text-sm text-muted">Counting customers near you…</p>
            ) : reach.enough ? (
              <Alert tone="info" title={`About ${plural(reach.reach ?? 0, 'customer')} ${area ? `in ${area}` : 'near you'}`}>
                They said yes to deals from takeaways near them. We leave out anyone who has already had {plural(alert.perWeek, 'deal')} that week.
              </Alert>
            ) : alert.test ? (
              <Alert tone="warning" title="Nobody can get this test yet">
                Someone on your team needs to turn on deal alerts in <Link href="/account" className={btn.link}>their account</Link>, with a postcode near the takeaway.
              </Alert>
            ) : (
              <Alert tone="warning" title={area ? `Not enough customers in ${area} then` : 'Not enough customers near you yet'}>
                We only sell an alert when it can reach at least {alert.minReach} people who asked for local deals. Please check back soon.
              </Alert>
            )}
            <button
              type="button"
              className={`${btn.primary} self-start`}
              disabled={busy || !ready}
              onClick={() =>
                void order(
                  { productKey: product.key, offerId, sendAt, area: area || undefined },
                  `Your alert is booked${alert.approval ? '. We check each one, then it goes out' : ''}. You’ll see below how many people got it, opened it, and tapped to order or call.`,
                )
              }
            >
              {alert.test ? 'Send a test' : `Pay ${money(product.price.total)} and ${when === 'now' && !alert.approval ? 'send' : 'book'}`}
            </button>
          </div>
        </div>
      )}
      <p className="text-[12.5px] text-muted mt-5">
        Alerts go out between {hour(alert.fromHour)} and {hour(alert.untilHour)}{alert.approval ? ', once our team has checked them' : ''}.
        {!alert.test && ` If yours can’t go out, or fewer than ${alert.minReach} people could get it when it’s due, we don’t send it and refund you in full.`}
      </p>
    </Card>
  );
}

function AddonCard({ product, need, locked, onOrder }: { product: AddonProduct; need: OrderingNeed | null; locked: boolean; onOrder: () => void }) {
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-display text-lg font-extrabold">{product.name}</h3>
        {need?.reason === 'broken_link' && <Tag tone="bad">Your link is broken</Tag>}
      </div>
      <p className="text-sm text-muted">{product.description}</p>
      {need && (
        <p className="text-sm font-semibold wrap-anywhere">
          {need.reason === 'broken_link' ? `${need.url} didn’t open when we checked it, so customers can’t order from it.` : 'Your listing has no ordering link, so customers can only call you.'}{' '}
          <Link href="/dashboard/profile" className={btn.link}>
            {need.reason === 'broken_link' ? 'Fix the link' : 'Add a link'}
          </Link>
        </p>
      )}
      <div className="mt-auto pt-2 flex items-center justify-between gap-3 flex-wrap">
        <span className="font-display text-lg font-extrabold">
          {priceLabel(product.price)} <span className="text-sm text-muted font-semibold">{PER[product.per] ?? product.per}</span>
        </span>
        <button type="button" className={btn.secondary} disabled={locked && product.kind !== 'enquiry'} onClick={onOrder}>
          {product.kind === 'enquiry' ? 'Ask about it' : 'Order'}
        </button>
      </div>
    </Card>
  );
}

/** The few details the team needs, then payment (or, for an enquiry, just the request). */
function OrderModal({ product, data, order, busy, error, onClose }: { product: AddonProduct; data: AddonsOverview; order: Order; busy: boolean; error: string | null; onClose: () => void }) {
  const [brief, setBrief] = useState('');
  const [offerId, setOfferId] = useState('');
  const [phone, setPhone] = useState(data.business.phone ?? '');
  const enquiry = product.kind === 'enquiry';
  const ask = BRIEFS[product.key];
  const aboutDeal = product.key === 'social_post' || product.key === 'promo_video';

  return (
    <Modal
      open
      onClose={onClose}
      title={product.name}
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={btn.primary}
            disabled={busy || (!enquiry && !brief.trim() && !offerId)}
            onClick={async () => {
              const ok = await order(
                { productKey: product.key, brief: brief || undefined, contactPhone: phone || undefined, offerId: offerId || undefined },
                enquiry ? 'Thank you. Our team will call you about your ordering website.' : 'Thank you. Our team will start on it and be in touch if they need anything.',
              );
              if (ok) onClose();
            }}
          >
            {enquiry ? 'Ask us to call' : `Pay ${money(product.price.total)}`}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">
          {product.description}
          {enquiry && ` It costs ${priceLabel(product.price)} ${PER[product.per] ?? product.per}. You pay nothing now: we call you to talk it through first.`}
        </p>
        {aboutDeal && data.offers.length > 0 && (
          <Field label="About one of your deals? (optional)">
            <select className={inputClass} value={offerId} onChange={(e) => setOfferId(e.target.value)}>
              <option value="">No, something else</option>
              {data.offers.map((o) => (
                <option key={o._id} value={o._id}>
                  {o.title}
                </option>
              ))}
            </select>
          </Field>
        )}
        {ask && (
          <Field label={ask.label}>
            <textarea className={`${inputClass} min-h-28`} maxLength={1000} placeholder={ask.placeholder} value={brief} onChange={(e) => setBrief(e.target.value)} />
          </Field>
        )}
        <Field label="Best number to reach you on">
          <input type="tel" autoComplete="tel" className={inputClass} value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        {product.key === 'done_for_you' && (
          <p className="text-[13px] text-muted">
            We’ll post your QR poster to {data.business.address}. Somewhere else? Tell us above.
          </p>
        )}
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
    </Modal>
  );
}

/** One alert: when and to whom, and once it has gone out, how many got it, opened it, and tapped to order or call. */
function AlertRow({ item, onCancel, busy }: { item: AddonOrder; onCancel: () => void; busy: boolean }) {
  const { status, label } = addonStatus(item);
  const figures: [string, number][] = item.results
    ? [
        ['Sent', item.sentPush + item.sentEmail],
        ['Opened', item.results.opened],
        ['Order taps', item.results.orderClicks],
        ['Call taps', item.results.callClicks],
      ]
    : [];
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 @lg:px-5 py-4 border-t border-line first:border-t-0 text-sm">
      <div className="flex-1 min-w-[min(100%,240px)]">
        <div className="font-bold wrap-anywhere">{item.offerId?.title ?? item.name}</div>
        <div className="text-muted">
          {[item.sendAt && dateTime(item.sendAt), item.area ? `Only ${item.area}` : 'Everyone nearby', item.test && 'Test'].filter(Boolean).join(' · ')}
        </div>
        {item.status === 'cancelled' && item.cancelReason && <div className="mt-1 wrap-anywhere">{item.cancelReason}</div>}
      </div>
      {figures.length > 0 && (
        <dl className="grid grid-cols-4 gap-x-5 max-@lg:w-full max-@lg:order-last">
          {figures.map(([name, n]) => (
            <div key={name} className="flex flex-col-reverse">
              <dt className="text-[12px] text-muted whitespace-nowrap">{name}</dt>
              <dd className="font-display text-lg font-extrabold leading-tight">{n}</dd>
            </div>
          ))}
        </dl>
      )}
      <span className="flex items-center gap-3">
        <StatusPill status={status} label={item.status === 'done' ? 'Sent' : label} />
        {item.status === 'pending_payment' && (
          <button type="button" className={btn.small} disabled={busy} onClick={onCancel}>
            Cancel
          </button>
        )}
      </span>
    </div>
  );
}

function OrderRow({ item, onCancel, busy }: { item: AddonOrder; onCancel: () => void; busy: boolean }) {
  const { status, label } = addonStatus(item);
  const canCancel = item.status === 'pending_payment' || (item.status === 'new' && item.kind === 'enquiry');
  return (
    <ListRow
      lead={item.name}
      title={item.status === 'cancelled' && item.cancelReason ? item.cancelReason : (item.offerId?.title ?? item.brief)}
      details={[date(item.createdAt)]}
      status={<StatusPill status={status} label={label} />}
      action={
        item.status === 'done' && item.resultUrl ? (
          <a href={item.resultUrl} target="_blank" rel="noopener noreferrer" className={btn.small}>
            Open
          </a>
        ) : canCancel ? (
          <button type="button" className={btn.small} disabled={busy} onClick={onCancel}>
            Cancel
          </button>
        ) : undefined
      }
    />
  );
}

function Addons() {
  const { business } = useBusiness();
  const params = useSearchParams();
  const { data, error, reload } = useApi<AddonsOverview>(business ? `/businesses/${business._id}/addons` : null);
  const action = useAction();
  const [ordering, setOrdering] = useState<AddonProduct | null>(null);
  const [paid] = useState(params.get('checkout') === 'success');
  if (!business || (!data && !error)) return <Spinner />;
  if (!data) return <Alert tone="danger">{error}</Alert>;

  const order: Order = async (body, done) => {
    const result = await action.run('order', () => api<Ordered>(`/businesses/${business._id}/addons/orders`, { method: 'POST', body: JSON.stringify(body) }));
    if (!result) return false;
    if (result.url) {
      window.location.href = result.url;
      return true;
    }
    action.setNotice(done);
    await reload();
    return true;
  };
  const cancel = async (item: AddonOrder) => {
    await action.run('cancel', () => api(`/addon-orders/${item._id}/cancel`, { method: 'POST' }), 'Cancelled');
    await reload();
  };
  const alert = data.products.find((p) => p.kind === 'alert');
  const others = data.products.filter((p) => p.kind !== 'alert');
  const alerts = data.orders.filter((o) => o.kind === 'alert');
  const work = data.orders.filter((o) => o.kind !== 'alert');
  const openEnquiry = data.orders.some((o) => o.productKey === 'ordering_website' && (o.status === 'new' || o.status === 'in_progress'));

  return (
    <DashboardPage title="Add-ons" subtitle="Extras that bring in more orders, when you want them.">
      <div className="flex flex-col gap-8">
        {!data.business.verified && (
          <Alert tone="warning" title="Verify your takeaway first" action={<Link href="/dashboard/verification" className={btn.small}>Continue</Link>}>
            You can order these once we’ve checked that you run the shop.
          </Alert>
        )}
        {paid && !action.notice && !action.error && <Alert tone="success" title="Thank you!">Your payment went through. Your order shows below once Stripe confirms it, usually within a minute.</Alert>}
        {!ordering && <Feedback error={action.error} notice={action.notice} />}

        {alert && <QuietDayAlert key={business._id} product={alert} data={data} takeaway={business} order={order} busy={!!action.busy} />}

        {alerts.length > 0 && (
          <section>
            <SectionTitle>Your alerts</SectionTitle>
            <List>
              {alerts.map((o) => (
                <AlertRow key={o._id} item={o} busy={!!action.busy} onCancel={() => void cancel(o)} />
              ))}
            </List>
          </section>
        )}

        {others.length > 0 && (
          <div className="grid @2xl:grid-cols-2 gap-4">
            {others
              .filter((p) => p.key !== 'ordering_website' || !openEnquiry)
              .map((p) => (
                <AddonCard
                  key={p.key}
                  product={p}
                  need={p.key === 'ordering_website' ? data.ordering : null}
                  locked={!data.business.verified}
                  onOrder={() => {
                    action.setError(null);
                    setOrdering(p);
                  }}
                />
              ))}
          </div>
        )}

        {work.length > 0 && (
          <section>
            <SectionTitle aside={<Link href="/dashboard/billing" className="text-sm font-bold text-primary py-3 -my-3">Invoices →</Link>}>Your orders</SectionTitle>
            <List>
              {work.map((o) => (
                <OrderRow key={o._id} item={o} busy={!!action.busy} onCancel={() => void cancel(o)} />
              ))}
            </List>
          </section>
        )}
      </div>
      {ordering && <OrderModal product={ordering} data={data} order={order} busy={!!action.busy} error={action.error} onClose={() => setOrdering(null)} />}
    </DashboardPage>
  );
}

export default function AddonsPage() {
  return (
    <OwnerOnly pageTitle="Add-ons">
      <Suspense fallback={<Spinner />}>
        <Addons />
      </Suspense>
    </OwnerOnly>
  );
}
