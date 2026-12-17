'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { Offer } from '@/lib/types';
import { track } from '@/lib/analytics';
import { offerHref } from '@/lib/offer-url';
import { ReportOfferDialog } from './ReportOffer';
import { useSaveOffer } from './SaveOfferButton';
import { FlagIcon, HeartIcon, MoreIcon, ShareIcon } from './icons';

const MENU_WIDTH = 288;
const GAP = 6;
const EDGE = 8;

/**
 * The ⋯ button in the corner of an offer card: save, report a problem and share, kept out of the card itself.
 *
 * The menu is a native popover, so it sits in the browser's top layer: the card's clipped tile, the 3D flip and
 * the cards after it can't cover it, and Esc or a tap outside closes it. Clicks are stopped at the root so the
 * menu never flips or opens the card underneath.
 */
export default function OfferMenu({
  offer,
  businessId,
  businessName,
  className = '',
}: {
  offer: Offer;
  businessId?: string;
  businessName?: string;
  className?: string;
}) {
  const menuId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [copied, setCopied] = useState(false);
  const save = useSaveOffer(offer._id, offer.title);

  // Place the menu under the button, right edges aligned, flipping above when there's no room below
  useEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const place = () => {
      const button = buttonRef.current;
      if (!button) return;
      const r = button.getBoundingClientRect();
      const left = Math.min(Math.max(EDGE, r.right - MENU_WIDTH), window.innerWidth - MENU_WIDTH - EDGE);
      const below = r.bottom + GAP;
      const height = menu.offsetHeight;
      const top = below + height > window.innerHeight - EDGE && r.top - GAP - height > EDGE ? r.top - GAP - height : below;
      menu.style.left = `${left}px`;
      menu.style.top = `${top}px`;
    };
    const close = () => menu.hidePopover();
    const onToggle = (e: Event) => {
      const isOpen = (e as ToggleEvent).newState === 'open';
      setOpen(isOpen);
      if (isOpen) {
        place();
        menu.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
        // A fixed menu would drift away from its card, so scrolling or resizing closes it
        window.addEventListener('scroll', close, { capture: true, passive: true, once: true });
        window.addEventListener('resize', close, { once: true });
      } else {
        window.removeEventListener('scroll', close, { capture: true });
        window.removeEventListener('resize', close);
      }
    };
    menu.addEventListener('toggle', onToggle);
    return () => {
      menu.removeEventListener('toggle', onToggle);
      window.removeEventListener('scroll', close, { capture: true });
      window.removeEventListener('resize', close);
    };
  }, []);

  function toggleSave() {
    menuRef.current?.hidePopover();
    void save.toggle();
  }

  function report() {
    menuRef.current?.hidePopover();
    setReporting(true);
  }

  async function share() {
    const url = `${window.location.origin}${offerHref(offer)}`;
    const text = businessName ? `${offer.displayLabel} at ${businessName}: ${offer.title}` : offer.title;
    const shared = (network: string) => track('share_offer', { offerId: offer._id, businessId, metadata: { network } });
    if (typeof navigator.share === 'function') {
      menuRef.current?.hidePopover();
      shared('native');
      await navigator.share({ title: text, url }).catch(() => {});
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      shared('copy');
      setCopied(true);
      setTimeout(() => {
        menuRef.current?.hidePopover();
        setCopied(false);
      }, 1200);
    } catch {
      /* clipboard unavailable */
    }
  }

  const item =
    'w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-left text-[14px] font-bold text-ink whitespace-nowrap hover:bg-surface focus-visible:bg-surface cursor-pointer';

  return (
    <span className={className} onClick={(e) => e.stopPropagation()}>
      <button
        ref={buttonRef}
        type="button"
        popoverTarget={menuId}
        aria-label="More options for this offer"
        aria-haspopup="menu"
        aria-expanded={open}
        className="w-8 h-8 rounded-full bg-card/90 text-ink-soft hover:text-ink hover:bg-card shadow-sm flex items-center justify-center cursor-pointer"
      >
        <MoreIcon className="w-5 h-5" />
      </button>
      <div
        ref={menuRef}
        id={menuId}
        popover="auto"
        role="menu"
        aria-label="Offer options"
        style={{ width: MENU_WIDTH }}
        className="fixed inset-auto m-0 p-1.5 bg-card text-ink border border-line rounded-2xl shadow-lg"
      >
        <button type="button" role="menuitem" onClick={toggleSave} className={item}>
          <HeartIcon className={`w-4 h-4 flex-none ${save.saved ? 'text-tomato fill-current' : 'text-muted'}`} />
          {save.saved ? 'Remove from saved' : 'Save offer'}
        </button>
        <button type="button" role="menuitem" onClick={report} className={item}>
          <FlagIcon className="w-4 h-4 flex-none text-muted" />
          Report a problem with this offer
        </button>
        <button type="button" role="menuitem" onClick={share} className={item}>
          <ShareIcon className="w-4 h-4 flex-none text-muted" />
          {copied ? 'Link copied' : 'Share'}
        </button>
      </div>
      <ReportOfferDialog offerId={offer._id} offerTitle={offer.title} open={reporting} onClose={() => setReporting(false)} />
      {save.signIn}
    </span>
  );
}
