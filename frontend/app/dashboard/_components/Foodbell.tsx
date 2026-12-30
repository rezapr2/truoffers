'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Alert, btn, Card, Field, inputClass, Modal } from '@/components/ui';
import { priceLabel, type FoodbellOffer, type FoodbellPlace } from '@/lib/addons';
import { track } from '@/lib/analytics';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useBusiness } from '@/lib/business-context';
import { useAction, useApi } from '@/lib/hooks';

const HEADING = 'Take orders on your own website';
const SMALL_PRINT = 'Foodbell and TruOffers are run by the same team.';
const thanks = (phone: string) => `Thank you. The Foodbell team will contact you on ${phone}.`;

function reasonText({ reason, url }: FoodbellOffer): string {
  switch (reason) {
    case 'no_link':
      return 'Your customers can’t order online from your TruOffers page yet.';
    case 'broken':
      return `Your order link (${url}) didn’t open when we checked it.`;
    case 'invalid':
      return `Your order link (${url}) isn’t a web address, so it doesn’t work.`;
    case 'mismatch':
      return `Your order link (${url}) isn’t on your own website or an ordering site we know.`;
  }
}

/** Null until it loads, and for anyone but the owner. */
function useFoodbell(): FoodbellOffer | null {
  const { business, isOwner } = useBusiness();
  const { data } = useApi<{ offer: FoodbellOffer | null }>(business && isOwner ? `/businesses/${business._id}/addons/foodbell` : null);
  return data?.offer ?? null;
}

/** Counts a view once, when it comes on screen. */
function Seen({ place, test, children }: { place: FoodbellPlace; test: boolean; children: ReactNode }) {
  const { business } = useBusiness();
  const businessId = business?._id;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!box.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        track('foodbell_view', { businessId, metadata: { place, test } });
        observer.disconnect();
      },
      { threshold: 0.4 },
    );
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [businessId, place, test]);
  return <div ref={box}>{children}</div>;
}

/** Three details to check and a tick. Outside the page's own form: Enter here must not save the profile. */
function FoodbellForm({ offer, place, onClose, onSent }: { offer: FoodbellOffer; place: FoodbellPlace; onClose: () => void; onSent: (phone: string) => void }) {
  const { user } = useAuth();
  const { business } = useBusiness();
  const action = useAction();
  const [takeaway, setTakeaway] = useState(business?.name ?? '');
  const [name, setName] = useState(user?.name ?? '');
  const [phone, setPhone] = useState(business?.phone ?? '');
  const [agreed, setAgreed] = useState(false);
  const ready = !!takeaway.trim() && !!name.trim() && !!phone.trim() && agreed;
  const send = async () => {
    const sent = await action.run('send', () =>
      api(`/businesses/${business!._id}/addons/orders`, {
        method: 'POST',
        body: JSON.stringify({ productKey: 'ordering_website', takeawayName: takeaway, contactName: name, contactPhone: phone, agreed, place }),
      }),
    );
    if (sent) onSent(phone.trim());
  };
  return createPortal(
    <Modal
      open
      onClose={onClose}
      title="Ask about Foodbell"
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={btn.primary} disabled={!!action.busy || !ready} onClick={() => void send()}>
            {action.busy ? 'Sending…' : 'Send'}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">
          Foodbell costs {priceLabel(offer.price)} a month.{offer.setupTerms ? ` ${offer.setupTerms}` : ''} You pay nothing now. Check your details, and the Foodbell team will contact you to talk it through.
        </p>
        {offer.test && <Alert tone="info">This is a test. The lead is marked as one when it arrives.</Alert>}
        <Field label="Takeaway name">
          <input className={inputClass} maxLength={120} value={takeaway} onChange={(e) => setTakeaway(e.target.value)} />
        </Field>
        <Field label="Your name">
          <input className={inputClass} maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Phone">
          <input type="tel" className={inputClass} maxLength={30} autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <label className="flex items-start gap-3 text-sm font-semibold cursor-pointer">
          <input type="checkbox" className="mt-0.5 w-5 h-5 flex-none accent-primary cursor-pointer" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          {offer.agreement}
        </label>
        {action.error && <Alert tone="danger">{action.error}</Alert>}
        <p className="text-[12.5px] text-muted">{SMALL_PRINT}</p>
      </div>
    </Modal>,
    document.body,
  );
}

/** "Ask about Foodbell", and the form it opens. */
function AskButton({ offer, place, className, onSent }: { offer: FoodbellOffer; place: FoodbellPlace; className: string; onSent: (phone: string) => void }) {
  const { business } = useBusiness();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => {
          track('foodbell_click', { businessId: business?._id, metadata: { place, test: offer.test } });
          setOpen(true);
        }}
      >
        Ask about Foodbell
      </button>
      {open && <FoodbellForm offer={offer} place={place} onClose={() => setOpen(false)} onSent={onSent} />}
    </>
  );
}

/**
 * On the dashboard's home, and after posting an offer while there is no order link. "Not now" puts it away for 30 days in
 * both places. Give it the takeaway's id as `key`.
 */
export function FoodbellCard({ place, className = '' }: { place: 'home' | 'offer_posted'; className?: string }) {
  const { business } = useBusiness();
  const offer = useFoodbell();
  const action = useAction();
  const [dismissed, setDismissed] = useState(false);
  const [phone, setPhone] = useState<string | null>(null);
  if (phone) return <Alert tone="success" className={className}>{thanks(phone)}</Alert>;
  if (!offer?.card || dismissed || (place === 'offer_posted' && offer.reason !== 'no_link')) return null;
  const dismiss = async () => {
    if (await action.run('dismiss', () => api(`/businesses/${business!._id}/addons/foodbell/dismiss`, { method: 'POST' }))) setDismissed(true);
  };
  return (
    <Seen place={place} test={offer.test}>
      <Card className={className}>
        <h2 className="font-display text-lg font-extrabold">{HEADING}</h2>
        <p className="text-sm text-muted mt-1.5 wrap-anywhere">
          {reasonText(offer)} {offer.description}
        </p>
        <div className="flex items-center gap-x-3 gap-y-2 flex-wrap mt-4">
          <AskButton offer={offer} place={place} className={btn.smallPrimary} onSent={setPhone} />
          <button type="button" className={btn.small} disabled={!!action.busy} onClick={() => void dismiss()}>
            Not now
          </button>
          <Link href="/dashboard/profile" className={`${btn.link} text-[13px] py-1.5`}>
            {offer.reason === 'no_link' ? 'I have an order link' : 'Change my link'}
          </Link>
        </div>
        {action.error && <Alert tone="danger" className="mt-4">{action.error}</Alert>}
        <p className="text-[12.5px] text-muted mt-3">{SMALL_PRINT}</p>
      </Card>
    </Seen>
  );
}

/** Under the order link in the profile. Its `key` holds the saved link and the changes a moderator is to check: either can end it. */
export function FoodbellNote() {
  const offer = useFoodbell();
  const [phone, setPhone] = useState<string | null>(null);
  if (phone) return <Alert tone="success">{thanks(phone)}</Alert>;
  if (!offer) return null;
  return (
    <Seen place="profile" test={offer.test}>
      <p className="text-[13px] text-muted">
        <strong className="text-ink">{HEADING}.</strong> {offer.description} <AskButton offer={offer} place="profile" className={btn.link} onSent={setPhone} />
      </p>
      <p className="text-[12.5px] text-muted mt-1">{SMALL_PRINT}</p>
    </Seen>
  );
}

/** With the other add-ons. */
export function FoodbellProduct({ offer, onSent }: { offer: FoodbellOffer; onSent: (notice: string) => void }) {
  return (
    <Seen place="addons" test={offer.test}>
      <Card className="flex flex-col gap-3 h-full">
        <h3 className="font-display text-lg font-extrabold">{HEADING}</h3>
        <p className="text-sm text-muted wrap-anywhere">
          {reasonText(offer)} {offer.description}{' '}
          <Link href="/dashboard/profile" className={btn.link}>
            {offer.reason === 'no_link' ? 'I have an order link' : 'Change my link'}
          </Link>
        </p>
        <div className="mt-auto pt-2 flex items-center justify-between gap-3 flex-wrap">
          <span className="font-display text-lg font-extrabold">
            {priceLabel(offer.price)} <span className="text-sm text-muted font-semibold">a month</span>
          </span>
          <AskButton offer={offer} place="addons" className={btn.secondary} onSent={(phone) => onSent(thanks(phone))} />
        </div>
        <p className="text-[12.5px] text-muted">{SMALL_PRINT}</p>
      </Card>
    </Seen>
  );
}
