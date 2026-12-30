'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Alert, btn, Card, EmptyState, Field, inputClass, Spinner } from '@/components/ui';
import { listGaps, type AddonProduct, type SetupForm } from '@/lib/addons';
import { useBusiness, type ManageData } from '@/lib/business-context';
import { plural } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { DashboardPage, OwnerOnly } from '../../_components/shared';
import PayPanel, { usePlaceOrder } from '../_components/PayPanel';
import { MAX_MB, MenuUploads, PhotoUploads, useUploads } from '../_components/uploads';

/** What we need to set up their page. Everything but the menu, the offers, the address and a number can wait. */
function OrderForm({ product, form, manage }: { product: AddonProduct; form: SetupForm; manage: ManageData }) {
  const businessId = manage.business._id;
  const { place, busy, error } = usePlaceOrder(businessId);
  const uploads = useUploads(businessId);
  const [menuUrl, setMenuUrl] = useState('');
  const [offersWanted, setOffersWanted] = useState('');
  const [notes, setNotes] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState(form.address);
  const [contactPhone, setContactPhone] = useState(form.phone ?? '');
  const { plan, usage } = manage;
  const max = plan.limits.maxLiveOffers;
  const room = max < 0 ? null : Math.max(0, max - usage.liveOffers);
  const missing = !uploads.of('menu').length && !menuUrl.trim()
    ? 'Add your menu'
    : !offersWanted.trim()
      ? 'Tell us which offers you want'
      : !deliveryAddress.trim()
        ? 'Enter your address'
        : !contactPhone.trim()
          ? 'Enter a phone number'
          : null;

  return (
    <div className="grid @3xl:grid-cols-[minmax(0,1fr)_300px] gap-6 items-start">
      <Card className="@container flex flex-col gap-7 min-w-0">
        {form.missing.length > 0 && <p className="text-sm font-semibold">Your page still needs {listGaps(form.missing)}. Send us what you have, and we’ll do the rest.</p>}

        <div className="flex flex-col gap-3">
          <span className="text-sm font-extrabold">Menu</span>
          <MenuUploads uploads={uploads} max={form.maxMenus} />
          <Field label="Or a link to it">
            <input inputMode="url" autoCapitalize="none" maxLength={500} className={inputClass} placeholder="For example, your website or Facebook page" value={menuUrl} onChange={(e) => setMenuUrl(e.target.value)} />
          </Field>
        </div>

        <div>
          <div className="flex items-baseline justify-between gap-3 mb-2">
            <span className="text-sm font-extrabold">Photos (optional)</span>
            <span className="text-[13px] text-muted">
              {uploads.of('photo').length} of {form.maxPhotos}
            </span>
          </div>
          <PhotoUploads uploads={uploads} max={form.maxPhotos} />
          <p className="text-[12.5px] text-muted mt-2">Your food, your shop, your logo. JPEG, PNG or WebP, up to {MAX_MB} MB each. Phone photos are fine.</p>
        </div>
        {uploads.error && <Alert tone="danger">{uploads.error}</Alert>}

        <Field
          label="Offers you’d like"
          hint={
            room === null
              ? undefined
              : room
                ? `Your ${plan.name} plan has room for ${plural(room, 'more live offer')}.`
                : `Your ${plan.name} plan has no room for another live offer. Pause one or upgrade, or we can’t post new ones.`
          }
        >
          <textarea className={`${inputClass} min-h-28`} maxLength={1000} placeholder="For example, 20% off on Tuesdays, and a family meal deal for £25" value={offersWanted} onChange={(e) => setOffersWanted(e.target.value)} />
        </Field>

        <Field label="Opening hours, and anything else (optional)">
          <textarea className={`${inputClass} min-h-28`} maxLength={1000} placeholder="For example, open 5pm to 11pm, closed on Mondays. Family run since 1998, and we’re known for our calzone" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>

        <Field label="Where to post your QR poster">
          <textarea className={`${inputClass} min-h-20`} maxLength={300} autoComplete="street-address" value={deliveryAddress} onChange={(e) => setDeliveryAddress(e.target.value)} />
        </Field>

        <Field label="Best number to reach you on" hint="Only if we have a question about your order." className="max-w-xs">
          <input type="tel" autoComplete="tel" maxLength={30} className={inputClass} value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} />
        </Field>
      </Card>

      <PayPanel
        product={product}
        missing={missing}
        disabled={!!uploads.uploading}
        busy={busy}
        error={error}
        onPay={() =>
          void place({
            productKey: product.key,
            menuIds: uploads.ids('menu'),
            photoIds: uploads.ids('photo'),
            menuUrl: menuUrl.trim() || undefined,
            offersWanted,
            brief: notes || undefined,
            deliveryAddress,
            contactPhone,
          })
        }
      >
        <ul className="flex flex-col gap-1.5 text-ink-soft list-disc pl-4">
          <li>We add your photos, menu, opening hours and description</li>
          <li>We write your first offers, within your plan’s limit</li>
          <li>You check it all before anything goes live</li>
          <li>We post a printed QR poster to your shop</li>
        </ul>
      </PayPanel>
    </div>
  );
}

function SetupPage() {
  const { business, manage } = useBusiness();
  const { data, error } = useApi<SetupForm>(business ? `/businesses/${business._id}/addons/setup` : null);
  if (error) return <DashboardPage title="Done-for-you setup"><Alert tone="danger">{error}</Alert></DashboardPage>;
  if (!business || !manage || !data) return <Spinner />;
  const { product, order } = data;
  return (
    <DashboardPage title={product?.name ?? 'Done-for-you setup'} subtitle={product?.description}>
      {order ? (
        <EmptyState title="We’re already working on this for you" action={<Link href={`/dashboard/addons/orders/${order._id}`} className={btn.primary}>See your order</Link>} />
      ) : !data.verified ? (
        <Alert tone="warning" title="Verify your takeaway first" action={<Link href="/dashboard/verification" className={btn.small}>Continue</Link>}>
          You can order this once we’ve checked that you run the shop.
        </Alert>
      ) : !product ? (
        <EmptyState title="This isn’t on sale right now" action={<Link href="/dashboard/addons" className={btn.primary}>See add-ons</Link>} />
      ) : (
        <OrderForm key={business._id} product={product} form={data} manage={manage} />
      )}
    </DashboardPage>
  );
}

export default function Page() {
  return (
    <OwnerOnly pageTitle="Done-for-you setup">
      <SetupPage />
    </OwnerOnly>
  );
}
