'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Alert, btn, Card, EmptyState, Field, inputClass, Spinner } from '@/components/ui';
import type { AddonProduct, ContentForm } from '@/lib/addons';
import { assetUrl } from '@/lib/api';
import { useBusiness } from '@/lib/business-context';
import { date, plural } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { DashboardPage, OwnerOnly } from '../../_components/shared';
import PayPanel, { usePlaceOrder } from '../_components/PayPanel';
import { MAX_MB, PHOTO_TYPES, PhotoUploads, useUploads } from '../_components/uploads';

const DAY = { weekday: 'long', day: 'numeric', month: 'long' } as const;
const WAITING: Record<string, string> = { pending: ' (waiting for approval)', scheduled: ' (starts later)' };

function OrderForm({ product, form, businessId, startOffer }: { product: AddonProduct; form: ContentForm; businessId: string; startOffer: string | null }) {
  const { place, busy, error } = usePlaceOrder(businessId);
  const uploads = useUploads(businessId);
  // The one they came from, or else the newest that is live
  const [offerId, setOfferId] = useState(() => (form.offers.find((o) => o._id === startOffer) ?? form.offers.find((o) => !WAITING[o.status]) ?? form.offers[0])._id);
  const [notes, setNotes] = useState('');
  const [rights, setRights] = useState(false);
  const video = product.key === 'promo_video';
  const offer = form.offers.find((o) => o._id === offerId);
  const endsFirst = !!offer?.endsAt && !!product.readyBy && offer.endsAt < product.readyBy;
  const photos = uploads.of('photo');
  const [logo] = uploads.of('logo');
  const logoUrl = logo?.url ?? form.logoUrl;
  const missing = !offer ? 'Choose an offer' : !photos.length ? 'Add at least one photo' : !rights ? 'Confirm you can use the photos' : null;

  return (
    <div className="grid @3xl:grid-cols-[minmax(0,1fr)_300px] gap-6 items-start">
      <Card className="@container flex flex-col gap-6 min-w-0">
        <Field label="Offer to promote">
          <select className={inputClass} value={offerId} onChange={(e) => setOfferId(e.target.value)}>
            {form.offers.map((o) => (
              <option key={o._id} value={o._id}>
                {o.title}
                {WAITING[o.status] ?? ''}
              </option>
            ))}
          </select>
        </Field>
        {endsFirst && (
          <Alert tone="warning" title={`This offer ends on ${date(offer.endsAt, DAY)}`} action={<Link href={`/dashboard/offers/${offer._id}/edit`} className={btn.small}>Edit offer</Link>}>
            That’s before your {video ? 'video' : 'post'} is ready. Choose another offer, or give this one a later end.
          </Alert>
        )}

        <div>
          <div className="flex items-baseline justify-between gap-3 mb-2">
            <span className="text-sm font-extrabold">Photos</span>
            <span className="text-[13px] text-muted">
              {photos.length} of {form.maxPhotos}
            </span>
          </div>
          <PhotoUploads uploads={uploads} max={form.maxPhotos} />
          <p className="text-[12.5px] text-muted mt-2">Your food, your shop, your team. JPEG, PNG or WebP, up to {MAX_MB} MB each. Bigger, brighter photos work best.</p>
        </div>

        <div>
          <span className="text-sm font-extrabold block mb-2">Logo (optional)</span>
          <div className="flex items-center gap-4">
            {logoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={assetUrl(logoUrl)} alt="Your logo" className="w-16 h-16 rounded-xl object-contain bg-surface flex-none" />
            )}
            <div className="flex flex-col items-start gap-1.5">
              <div className="flex items-center gap-3">
                <label className={`${btn.small} focus-within:ring-2 focus-within:ring-primary ${uploads.uploading ? 'opacity-50 pointer-events-none' : ''}`}>
                  {uploads.uploading === 'logo' ? 'Uploading…' : logoUrl ? 'Use a different one' : 'Upload'}
                  <input
                    type="file"
                    accept={PHOTO_TYPES}
                    className="sr-only"
                    disabled={!!uploads.uploading}
                    onChange={(e) => {
                      const picked = [...(e.target.files ?? [])];
                      e.target.value = '';
                      if (picked.length) void uploads.add('logo', picked);
                    }}
                  />
                </label>
                {logo && (
                  <button type="button" className="text-[13px] font-bold text-muted hover:text-danger cursor-pointer" onClick={() => uploads.remove(logo._id)}>
                    Remove
                  </button>
                )}
              </div>
              {form.logoUrl && !logo && <span className="text-[12.5px] text-muted">We’ll use the one on your profile.</span>}
            </div>
          </div>
        </div>
        {uploads.error && <Alert tone="danger">{uploads.error}</Alert>}

        <Field label="Notes (optional)">
          <textarea
            className={`${inputClass} min-h-28`}
            maxLength={1000}
            placeholder={video ? 'For example, start with the pizza oven, and say we’re open until midnight' : 'For example, use our green and gold, and mention free delivery'}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>

        <label className="flex items-start gap-3 text-sm font-semibold cursor-pointer">
          <input type="checkbox" className="mt-0.5 w-5 h-5 flex-none accent-primary cursor-pointer" checked={rights} onChange={(e) => setRights(e.target.checked)} />
          {form.rights}
        </label>
      </Card>

      <PayPanel
        product={product}
        missing={missing}
        disabled={!!uploads.uploading}
        busy={busy}
        error={error}
        onPay={() => void place({ productKey: product.key, offerId, brief: notes || undefined, logoId: logo?._id, photoIds: uploads.ids('photo'), rights })}
      >
        <div>
          <div className="font-extrabold">{product.deliveryDays ? `Ready to check in ${plural(product.deliveryDays, 'working day')}` : 'Delivery time not set yet'}</div>
          {product.readyBy && <div className="text-muted">Order today and it’s ready by {date(product.readyBy, DAY)}.</div>}
        </div>
        <ul className="flex flex-col gap-1.5 text-ink-soft list-disc pl-4">
          <li>We make it from your photos and your offer</li>
          <li>You check it first, with one round of changes included</li>
          <li>Then download it and use it wherever you like</li>
        </ul>
      </PayPanel>
    </div>
  );
}

function ContentOrderPage() {
  const { business } = useBusiness();
  const params = useSearchParams();
  const { data, error } = useApi<ContentForm>(business ? `/businesses/${business._id}/addons/content` : null);
  if (error) return <DashboardPage title="Order"><Alert tone="danger">{error}</Alert></DashboardPage>;
  if (!business || !data) return <Spinner />;
  const product = data.products.find((p) => p.key === params.get('product'));
  return (
    <DashboardPage title={product?.name ?? 'Order'} subtitle={product?.description}>
      {!data.verified ? (
        <Alert tone="warning" title="Verify your takeaway first" action={<Link href="/dashboard/verification" className={btn.small}>Continue</Link>}>
          You can order this once we’ve checked that you run the shop.
        </Alert>
      ) : !product ? (
        <EmptyState title="This isn’t on sale right now" action={<Link href="/dashboard/addons" className={btn.primary}>See add-ons</Link>} />
      ) : !data.offers.length ? (
        <EmptyState title="Post an offer first" action={<Link href="/dashboard/offers/new" className={btn.primary}>Post an offer</Link>}>
          We make it about one of your offers.
        </EmptyState>
      ) : (
        <OrderForm key={`${business._id}:${product.key}`} product={product} form={data} businessId={business._id} startOffer={params.get('offer')} />
      )}
    </DashboardPage>
  );
}

export default function Page() {
  return (
    <OwnerOnly pageTitle="Order">
      <Suspense fallback={<Spinner />}>
        <ContentOrderPage />
      </Suspense>
    </OwnerOnly>
  );
}
