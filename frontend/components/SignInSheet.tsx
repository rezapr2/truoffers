'use client';

import Link from 'next/link';
import { createPortal } from 'react-dom';
import { forgetAction } from '@/lib/pending-action';
import CustomerSignIn from './CustomerSignIn';
import { Modal } from './ui';

/**
 * Sign in without leaving the page: a bottom sheet on phones, a dialog on larger screens. What the visitor was
 * doing is remembered (lib/pending-action) and finished by PendingActions once they are in; closing the sheet
 * forgets it. Portalled to <body> and stopping clicks, so it works inside any card or link.
 */
export default function SignInSheet({ open, onClose, title, subtitle }: { open: boolean; onClose: () => void; title: string; subtitle?: string }) {
  if (!open) return null;
  // The page to come back to from the emailed link (only ever rendered in the browser, once opened)
  const here = `${window.location.pathname}${window.location.search}`;
  const dismiss = () => {
    forgetAction();
    onClose();
  };
  return createPortal(
    <div onClick={(e) => e.stopPropagation()}>
      <Modal open onClose={dismiss} title={title}>
        {subtitle && <p className="text-sm text-muted -mt-1 mb-5">{subtitle}</p>}
        <CustomerSignIn next={here} onSignedIn={onClose} />
        <p className="text-[12px] text-muted text-center mt-5">
          New here? Continuing creates your free account. By continuing you agree to our{' '}
          <Link href="/terms" className="font-bold text-ink-soft">
            Terms
          </Link>{' '}
          and{' '}
          <Link href="/privacy" className="font-bold text-ink-soft">
            Privacy policy
          </Link>
          .
        </p>
      </Modal>
    </div>,
    document.body,
  );
}
