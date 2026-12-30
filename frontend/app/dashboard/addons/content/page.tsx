'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { TrashIcon, UploadIcon } from '@/components/icons';
import { Alert, btn, Card, EmptyState, Field, inputClass, Spinner } from '@/components/ui';
import type { AddonFile, AddonProduct, ContentForm } from '@/lib/addons';
import { api, assetUrl, errorMessage, upload } from '@/lib/api';
import { useBusiness } from '@/lib/business-context';
import { date, money, plural } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';
import { DashboardPage, OwnerOnly } from '../../_components/shared';

const PHOTO_TYPES = 'image/jpeg,image/png,image/webp';
// As the API's PHOTO_BYTES
const MAX_MB = 15;
const DAY = { weekday: 'long', day: 'numeric', month: 'long' } as const;
const WAITING: Record<string, string> = { pending: ' (waiting for approval)', scheduled: ' (starts later)' };

/** Adds photos one at a time, so one that fails doesn't lose the others. */
function usePhotos(businessId: string) {
  const [photos, setPhotos] = useState<AddonFile[]>([]);
  const [logo, setLogo] = useState<AddonFile | null>(null);
  const [uploading, setUploading] = useState<'photo' | 'logo' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const add = async (kind: 'photo' | 'logo', files: File[]) => {
    setUploading(kind);
    setError(null);
    for (const file of files) {
      try {
        if (file.size > MAX_MB * 1024 * 1024) throw new Error(`it’s bigger than ${MAX_MB} MB`);
        const saved = await upload<AddonFile>(`/businesses/${businessId}/addons/files`, file, { kind });
        if (kind === 'logo') setLogo(saved);
        else setPhotos((all) => [...all, saved]);
      } catch (err) {
        setError(`${file.name} wasn’t added: ${errorMessage(err)}`);
      }
    }
    setUploading(null);
  };
  return { photos, logo, uploading, error, add, setLogo, remove: (id: string) => setPhotos((all) => all.filter((p) => p._id !== id)) };
}

function OrderForm({ product, form, businessId, startOffer }: { product: AddonProduct; form: ContentForm; businessId: string; startOffer: string | null }) {
  const router = useRouter();
  const action = useAction();
  const files = usePhotos(businessId);
  // The one they came from, or else the newest that is live
  const [offerId, setOfferId] = useState(() => (form.offers.find((o) => o._id === startOffer) ?? form.offers.find((o) => !WAITING[o.status]) ?? form.offers[0])._id);
  const [notes, setNotes] = useState('');
  const [rights, setRights] = useState(false);
  const placed = useRef<string | null>(null);
  const video = product.key === 'promo_video';
  const offer = form.offers.find((o) => o._id === offerId);
  const endsFirst = !!offer?.endsAt && !!product.readyBy && offer.endsAt < product.readyBy;
  const room = form.maxPhotos - files.photos.length;
  const logoUrl = files.logo?.url ?? form.logoUrl;
  const missing = !offer ? 'Choose an offer' : !files.photos.length ? 'Add at least one photo' : !rights ? 'Confirm you can use the photos' : null;

  // Back from the payment page to this form as they left it: its photos are on that order now
  useEffect(() => {
    const back = (e: PageTransitionEvent) => {
      if (e.persisted && placed.current) router.replace(`/dashboard/addons/orders/${placed.current}`);
    };
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, [router]);

  const pay = async () => {
    const body = { productKey: product.key, offerId, brief: notes || undefined, logoId: files.logo?._id, photoIds: files.photos.map((p) => p._id), rights };
    const done = await action.run('order', () => api<{ orderId: string; url?: string }>(`/businesses/${businessId}/addons/orders`, { method: 'POST', body: JSON.stringify(body) }));
    if (!done) return;
    placed.current = done.orderId;
    if (done.url) window.location.href = done.url;
    else router.push(`/dashboard/addons/orders/${done.orderId}`);
  };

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
              {files.photos.length} of {form.maxPhotos}
            </span>
          </div>
          <div className="grid grid-cols-3 @lg:grid-cols-5 gap-2.5 @lg:gap-3">
            {files.photos.map((photo) => (
              <div key={photo._id} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={assetUrl(photo.url)} alt={photo.name} className="w-full aspect-square object-cover rounded-xl" />
                <button type="button" aria-label={`Remove ${photo.name}`} onClick={() => files.remove(photo._id)} className="tap-overlay absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-card/90 flex items-center justify-center cursor-pointer">
                  <TrashIcon className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            {room > 0 && (
              <label className={`aspect-square rounded-xl border-2 border-dashed border-line flex flex-col items-center justify-center gap-1 text-muted text-xs font-bold cursor-pointer hover:border-primary focus-within:border-primary ${files.uploading ? 'opacity-50 pointer-events-none' : ''}`}>
                <UploadIcon className="w-5 h-5" />
                {files.uploading === 'photo' ? 'Uploading…' : 'Add photos'}
                <input
                  type="file"
                  multiple
                  accept={PHOTO_TYPES}
                  className="sr-only"
                  disabled={!!files.uploading}
                  onChange={(e) => {
                    const picked = [...(e.target.files ?? [])].slice(0, room);
                    e.target.value = '';
                    if (picked.length) void files.add('photo', picked);
                  }}
                />
              </label>
            )}
          </div>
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
                <label className={`${btn.small} focus-within:ring-2 focus-within:ring-primary ${files.uploading ? 'opacity-50 pointer-events-none' : ''}`}>
                  {files.uploading === 'logo' ? 'Uploading…' : logoUrl ? 'Use a different one' : 'Upload'}
                  <input
                    type="file"
                    accept={PHOTO_TYPES}
                    className="sr-only"
                    disabled={!!files.uploading}
                    onChange={(e) => {
                      const picked = [...(e.target.files ?? [])];
                      e.target.value = '';
                      if (picked.length) void files.add('logo', picked);
                    }}
                  />
                </label>
                {files.logo && (
                  <button type="button" className="text-[13px] font-bold text-muted hover:text-danger cursor-pointer" onClick={() => files.setLogo(null)}>
                    Remove
                  </button>
                )}
              </div>
              {form.logoUrl && !files.logo && <span className="text-[12.5px] text-muted">We’ll use the one on your profile.</span>}
            </div>
          </div>
        </div>
        {files.error && <Alert tone="danger">{files.error}</Alert>}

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

      <aside className="bg-surface rounded-3xl p-5 flex flex-col gap-4 text-sm @3xl:sticky @3xl:top-6">
        <div>
          <div className="font-extrabold">{product.deliveryDays ? `Ready to check in ${plural(product.deliveryDays, 'working day')}` : 'Delivery time not set yet'}</div>
          {product.readyBy && <div className="text-muted">Order today and it’s ready by {date(product.readyBy, DAY)}.</div>}
        </div>
        <ul className="flex flex-col gap-1.5 text-ink-soft list-disc pl-4">
          <li>We make it from your photos and your offer</li>
          <li>You check it first, with one round of changes included</li>
          <li>Then download it and use it wherever you like</li>
        </ul>
        <div className="border-t border-line pt-3">
          {!product.price.inclusive && (
            <>
              <div className="flex justify-between">
                <span>Price</span>
                <span>{money(product.price.amount)}</span>
              </div>
              <div className="flex justify-between text-muted">
                <span>VAT</span>
                <span>{money(product.price.vat)}</span>
              </div>
            </>
          )}
          <div className="flex justify-between font-extrabold mt-1">
            <span>Total{product.price.inclusive ? ', including VAT' : ''}</span>
            <span>{money(product.price.total)}</span>
          </div>
        </div>
        {product.test && <Alert tone="info" title="Test mode">Order as a takeaway will. No real money is taken.</Alert>}
        {action.error && <Alert tone="danger">{action.error}</Alert>}
        <button type="button" className={btn.primary} disabled={!!missing || !!action.busy || !!files.uploading} onClick={() => void pay()}>
          {action.busy ? 'One moment…' : product.test ? 'Place a test order' : `Pay ${money(product.price.total)}`}
        </button>
        {missing && <p className="text-[12.5px] text-muted text-center -mt-2">{missing} to continue.</p>}
      </aside>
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
