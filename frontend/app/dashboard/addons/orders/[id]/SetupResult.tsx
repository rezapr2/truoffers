'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { WEEK } from '@/components/OpeningHoursFields';
import { Alert, btn, Card, Feedback, Field, inputClass, Modal, SectionTitle, StatusPill } from '@/components/ui';
import type { PageDraft, SetupOrder } from '@/lib/addons';
import { api, assetUrl } from '@/lib/api';
import { useBusiness } from '@/lib/business-context';
import { date, money, plural } from '@/lib/format';
import { useAction } from '@/lib/hooks';
import { offerTerms, priceText, shownPrice } from '@/lib/offer-display';

const Part = ({ title, children }: { title: ReactNode; children: ReactNode }) => (
  <section>
    <h3 className="text-sm font-extrabold mb-2">{title}</h3>
    {children}
  </section>
);

/** What the team wrote for the page. Only what changes: the rest stays as it is. */
function PagePreview({ page }: { page: PageDraft }) {
  const { description, openingHours: hours, logoUrl, coverUrl, photos, menu, menuPdfUrl } = page;
  const sections = [...new Set(menu?.map((dish) => dish.section))];
  return (
    <>
      {coverUrl && (
        <Part title="Cover photo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={assetUrl(coverUrl)} alt="Your new cover" className="w-full aspect-[3/1] object-cover rounded-2xl" />
        </Part>
      )}
      {logoUrl && (
        <Part title="Logo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={assetUrl(logoUrl)} alt="Your new logo" className="w-20 h-20 object-contain rounded-2xl bg-surface" />
        </Part>
      )}
      {photos && (
        <Part title="Photos">
          <div className="grid grid-cols-3 @lg:grid-cols-5 gap-2.5">
            {photos.map((url) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={url} src={assetUrl(url)} alt="" className="w-full aspect-square object-cover rounded-xl" />
            ))}
          </div>
        </Part>
      )}
      {description && (
        <Part title="Description">
          <p className="text-sm whitespace-pre-wrap wrap-anywhere">{description}</p>
        </Part>
      )}
      {hours && (
        <Part title="Opening hours">
          <dl className="text-sm max-w-sm">
            {WEEK.map((day) => (
              <div key={day} className="flex justify-between gap-4 py-1.5 border-b border-line last:border-0">
                <dt className="capitalize text-muted">{day}</dt>
                <dd className="font-semibold text-right">{hours[day] || 'Not given'}</dd>
              </div>
            ))}
          </dl>
        </Part>
      )}
      {!!menu?.length && (
        <Part title={`Menu: ${plural(menu.length, 'dish', 'dishes')} to add`}>
          <div className="flex flex-col gap-4 max-h-[32rem] overflow-y-auto border border-line rounded-2xl p-4">
            {sections.map((section) => (
              <div key={section}>
                <div className="font-extrabold text-sm mb-1">{section}</div>
                <ul className="text-sm">
                  {menu
                    .filter((dish) => dish.section === section)
                    .map((dish) => (
                      <li key={dish._id} className="flex justify-between gap-4 py-1">
                        <span className="min-w-0 wrap-anywhere">
                          {dish.name}
                          {dish.description && <span className="block text-[12.5px] text-muted">{dish.description}</span>}
                        </span>
                        <span className="font-bold">{money(dish.price)}</span>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
        </Part>
      )}
      {menuPdfUrl && (
        <Part title="Menu PDF">
          <a href={assetUrl(menuPdfUrl)} target="_blank" rel="noopener noreferrer" className={btn.small}>
            Open the PDF
          </a>
        </Part>
      )}
    </>
  );
}

function OfferRow({ offer, live }: { offer: SetupOrder['offers'][number]; live: boolean }) {
  const price = shownPrice(offer);
  return (
    <li className="border border-line rounded-2xl p-4 flex flex-col gap-1.5 text-sm">
      <div className="flex items-start justify-between gap-3">
        <span className="font-display text-base font-extrabold text-primary">{offer.displayLabel}</span>
        {live && <StatusPill status={offer.status} />}
      </div>
      <div className="font-bold wrap-anywhere">
        {offer.title}
        {price !== undefined && ` · ${priceText(price)}`}
      </div>
      {!live && offer.description && <p className="text-ink-soft wrap-anywhere">{offer.description}</p>}
      {!live && (
        <p className="text-muted">
          {offerTerms(offer)
            .map((term) => `${term.label}: ${term.value}`)
            .join(' · ')}
          {offer.terms && `. ${offer.terms}`}
        </p>
      )}
      {live && offer.notLive && (
        <p className="text-muted">
          {offer.notLive}{' '}
          {offer.status === 'draft' && (
            <Link href={`/dashboard/offers/${offer._id}/edit`} className={btn.link}>
              Open the offer
            </Link>
          )}
        </p>
      )}
    </li>
  );
}

/** The page and offers the team wrote: to approve or change, and once approved, where they are. */
export default function SetupResult({ order, onChanged }: { order: SetupOrder; onChanged: (order: SetupOrder) => void }) {
  const { reload } = useBusiness();
  const action = useAction();
  const [asking, setAsking] = useState<'approve' | 'changes' | null>(null);
  const [text, setText] = useState('');
  const { offers, page = {} } = order;

  const send = async (path: 'approve' | 'changes', body: object) => {
    const next = await action.run(path, () => api<SetupOrder>(`/addon-orders/${order._id}/setup/${path}`, { method: 'POST', body: JSON.stringify({ readyAt: order.readyAt, ...body }) }));
    if (!next) return;
    setAsking(null);
    onChanged(next);
    // The dashboard shows how many offers are live
    if (path === 'approve') void reload();
  };
  const ask = (what: 'approve' | 'changes') => {
    action.setError(null);
    setAsking(what);
  };
  const offerList = (live: boolean) => (
    <ul className="grid @2xl:grid-cols-2 gap-3">
      {offers.map((offer) => (
        <OfferRow key={offer._id} offer={offer} live={live} />
      ))}
    </ul>
  );

  if (order.ownerApprovedAt) {
    return (
      <Card className="@container flex flex-col gap-6 min-w-0">
        <Alert
          tone="success"
          title="Your page is live"
          action={
            <Link href={`/takeaway/${order.business.slug}`} className={btn.small}>
              See your page
            </Link>
          }
        >
          You approved it on {date(order.ownerApprovedAt)}. You can change it at any time in your profile.
        </Alert>
        {offers.length > 0 && <Part title="Your offers">{offerList(true)}</Part>}
        <Part title="Your QR poster">
          <p className="text-sm">
            {order.posterSentAt ? (
              <>
                We posted it on {date(order.posterSentAt)}. {order.posterScans ? `It’s been scanned ${order.posterScans === 1 ? 'once' : plural(order.posterScans, 'time')}.` : 'We’ll count here how often it’s scanned.'}
              </>
            ) : (
              'We’re printing it now, and we’ll email you when it’s in the post.'
            )}
          </p>
        </Part>
      </Card>
    );
  }

  return (
    <Card className="@container flex flex-col gap-6 min-w-0">
      <div>
        <SectionTitle className="mb-1!">Check your page</SectionTitle>
        <p className="text-sm text-muted">This is what we’ll add. Nothing goes live until you approve it.</p>
      </div>
      {!asking && <Feedback error={action.error} />}
      <PagePreview page={page} />
      {offers.length > 0 && <Part title="Offers">{offerList(false)}</Part>}
      <div className="flex gap-3 flex-wrap border-t border-line pt-5">
        <button type="button" className={btn.primary} disabled={!!action.busy} onClick={() => ask('approve')}>
          Approve
        </button>
        <button type="button" className={btn.secondary} disabled={!!action.busy} onClick={() => ask('changes')}>
          Ask for changes
        </button>
      </div>

      <Modal
        open={asking === 'approve'}
        onClose={() => setAsking(null)}
        title="Put this live?"
        footer={
          <>
            <button type="button" className={btn.secondary} onClick={() => setAsking(null)}>
              Not yet
            </button>
            <button type="button" className={btn.primary} disabled={!!action.busy} onClick={() => void send('approve', {})}>
              {action.busy ? 'One moment…' : 'Approve and go live'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-muted">
            Customers will see your new page{offers.length ? ` and ${plural(offers.length, 'offer')}` : ''} straight away. Check the prices, hours and dates first. You can edit everything yourself later.
          </p>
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
            <button type="button" className={btn.primary} disabled={!!action.busy || text.trim().length < 3} onClick={() => void send('changes', { text })}>
              Send
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Your changes">
            <textarea className={`${inputClass} min-h-32`} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          {action.error && <Alert tone="danger">{action.error}</Alert>}
        </div>
      </Modal>
    </Card>
  );
}
