'use client';

import Link from 'next/link';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '@/lib/api';
import { track } from '@/lib/analytics';
import { offerBusiness, offerTiming, openStatus, timeLeft } from '@/lib/offer-display';
import { offerHref } from '@/lib/offer-url';
import { referralUrl, trackOrderClick } from '@/lib/order-link';
import type { Offer } from '@/lib/types';
import { useNow } from '@/lib/use-now';
import BusinessLogo from './BusinessLogo';
import FollowButton from './FollowButton';
import { SaveOfferHeart } from './SaveOfferButton';
import VerifiedBadge from './VerifiedBadge';
import { Modal } from './ui';
import { CheckIcon, CopyIcon, PhoneIcon } from './icons';

function sessionId() {
  try {
    return sessionStorage.getItem('truoffers_sid');
  } catch {
    return null;
  }
}

/**
 * How to use an offer: the code (tap to copy), what to show in store, or the number to call, then the terms and
 * the Order online button (or Call, for offers redeemed by phone). A bottom sheet on phones and a dialog on larger screens (Modal), so the card grid
 * underneath never moves. Every step is logged and shows in the business's Insights.
 */
export default function RedeemSheet({ offer, open, onClose }: { offer: Offer; open: boolean; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const now = useNow();
  if (!open) return null;
  const business = offerBusiness(offer);
  const businessId = typeof offer.businessId === 'string' ? offer.businessId : business._id;
  const orderUrl = offer.redemptionUrl || business.orderUrl;
  const timing = offerTiming(offer, now ?? undefined, now && timeLeft(offer, now));
  const status = openStatus(business);

  const redeemed = (channel: string) =>
    void api(`/offers/${offer._id}/redeem`, { method: 'POST', body: JSON.stringify({ sessionId: sessionId(), channel }) }).catch(() => {});

  async function copyCode() {
    if (!offer.code) return;
    track('code_copy', { offerId: offer._id, businessId });
    redeemed('code_copy');
    try {
      await navigator.clipboard.writeText(offer.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard unavailable: the code is on screen to type */
    }
  }

  return createPortal(
    <div onClick={(e) => e.stopPropagation()}>
      <Modal
        open
        onClose={onClose}
        actions={<SaveOfferHeart offerId={offer._id} offerTitle={offer.title} className="w-9 h-9 rounded-xl bg-surface" />}
        title={
          <>
            <span className="block text-[26px] leading-tight text-brand-deep">{offer.displayLabel}</span>
            {offer.title && <span className="block mt-1.5 font-sans text-[14.5px] font-bold leading-snug text-ink-soft">{offer.title}</span>}
          </>
        }
      >
        <div className="flex flex-col gap-5">
          <div className="flex items-center gap-3">
            <BusinessLogo business={business} size="sm" className="ring-0" />
            <div className="min-w-0 flex-1 font-extrabold flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="max-w-full leading-snug wrap-anywhere">{business.name}</span>
              <VerifiedBadge level={business.verificationLevel} className="text-[11px]" quiet />
            </div>
            {businessId && <FollowButton businessId={businessId} businessName={business.name} />}
          </div>

          <div className="bg-brand-deep text-white rounded-2xl p-5">
            <div className="text-[12px] font-extrabold uppercase tracking-wide text-sun mb-2">How to redeem</div>
            {offer.redemptionType === 'code' && offer.code ? (
              <button
                type="button"
                onClick={copyCode}
                aria-label={copied ? `Code ${offer.code} copied` : `Copy code ${offer.code}`}
                className={`w-full flex items-center justify-between gap-3 rounded-xl px-4 py-3 cursor-pointer transition-[background-color,transform] active:scale-[0.98] ${copied ? 'bg-leaf-soft text-ink' : 'bg-white text-ink hover:bg-sun-soft'}`}
              >
                <span className="font-display font-extrabold text-2xl tracking-wide">{offer.code}</span>
                <span aria-live="polite" className={`inline-flex items-center gap-1.5 text-[13px] font-bold ${copied ? 'text-verified' : 'text-muted-2'}`}>
                  {copied ? <CheckIcon key="copied" className="w-4 h-4 pop-in" /> : <CopyIcon key="copy" className="w-4 h-4" />}
                  {copied ? 'Copied!' : 'Tap to copy'}
                </span>
              </button>
            ) : (
              <p className="text-[15px] font-bold leading-relaxed">
                {offer.redemptionType === 'show_in_store' && 'Show this screen when you order in the shop.'}
                {offer.redemptionType === 'direct_link' && 'Order online: the discount is applied for you.'}
                {offer.redemptionType === 'phone' && `Call${business.phone ? ` ${business.phone}` : ''} and mention TruOffers.`}
                {offer.redemptionType === 'code' && !offer.code && 'Mention TruOffers when you order.'}
              </p>
            )}
          </div>

          {(offer.description || offer.terms || offer.minOrder > 0 || timing || status) && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[14px]">
              {offer.description && (
                <>
                  <dt className="font-bold text-muted">Offer</dt>
                  <dd>{offer.description}</dd>
                </>
              )}
              {timing && (
                <>
                  <dt className="font-bold text-muted">When</dt>
                  <dd>{timing}</dd>
                </>
              )}
              {offer.minOrder > 0 && (
                <>
                  <dt className="font-bold text-muted">Min order</dt>
                  <dd>£{offer.minOrder}</dd>
                </>
              )}
              {status && (
                <>
                  <dt className="font-bold text-muted">Takeaway</dt>
                  <dd className={status.open ? 'text-verified font-bold' : ''}>{status.label}</dd>
                </>
              )}
              {offer.terms && (
                <>
                  <dt className="font-bold text-muted">Terms</dt>
                  <dd className="text-ink-soft">{offer.terms}</dd>
                </>
              )}
            </dl>
          )}

          <div className="flex gap-3 flex-wrap">
            {orderUrl && offer.redemptionType !== 'phone' && (
              <a
                href={referralUrl(orderUrl, offer._id)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  trackOrderClick(e, orderUrl, offer._id, { offerId: offer._id, businessId });
                  if (offer.redemptionType === 'direct_link') redeemed('order_link');
                }}
                className="btn-sun flex-1 text-center text-[15px] font-extrabold px-5 py-3.5 rounded-full"
              >
                Order online
              </a>
            )}
            {business.phone && offer.redemptionType === 'phone' && (
              <a
                href={`tel:${business.phone.replace(/\s+/g, '')}`}
                onClick={() => {
                  track('call_click', { offerId: offer._id, businessId });
                  redeemed('call');
                }}
                className="flex-1 inline-flex items-center justify-center gap-2 border-[1.5px] border-line text-[15px] font-extrabold px-5 py-3.5 rounded-full hover:border-primary hover:text-primary transition-colors"
              >
                <PhoneIcon className="w-4 h-4" />
                Call
              </a>
            )}
          </div>
          <Link href={offerHref(offer)} className="text-sm font-bold text-primary self-center">
            Full offer details →
          </Link>
        </div>
      </Modal>
    </div>,
    document.body,
  );
}
