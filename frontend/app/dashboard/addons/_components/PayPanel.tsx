'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { Alert, btn } from '@/components/ui';
import type { AddonProduct } from '@/lib/addons';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { useAction } from '@/lib/hooks';

/** Places an order for a service, then goes to pay for it, or straight to the order when there is nothing to pay. */
export function usePlaceOrder(businessId: string) {
  const router = useRouter();
  const action = useAction();
  const placed = useRef<string | null>(null);

  // Back from the payment page to this form as they left it: its files are on that order now
  useEffect(() => {
    const back = (e: PageTransitionEvent) => {
      if (e.persisted && placed.current) router.replace(`/dashboard/addons/orders/${placed.current}`);
    };
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, [router]);

  const { run } = action;
  const place = useCallback(
    async (body: Record<string, unknown>) => {
      const done = await run('order', () => api<{ orderId: string; url?: string }>(`/businesses/${businessId}/addons/orders`, { method: 'POST', body: JSON.stringify(body) }));
      if (!done) return;
      placed.current = done.orderId;
      if (done.url) window.location.href = done.url;
      else router.push(`/dashboard/addons/orders/${done.orderId}`);
    },
    [businessId, router, run],
  );
  return { place, busy: !!action.busy, error: action.error };
}

/** Beside an order form: what they get, what it costs, and the button. `missing`: what the form still needs. */
export default function PayPanel({ product, missing, disabled, busy, error, onPay, children }: { product: AddonProduct; missing: string | null; disabled?: boolean; busy: boolean; error: string | null; onPay: () => void; children: ReactNode }) {
  const { price } = product;
  return (
    <aside className="bg-surface rounded-3xl p-5 flex flex-col gap-4 text-sm @3xl:sticky @3xl:top-6">
      {children}
      <div className="border-t border-line pt-3">
        {!price.inclusive && (
          <>
            <div className="flex justify-between">
              <span>Price</span>
              <span>{money(price.amount)}</span>
            </div>
            <div className="flex justify-between text-muted">
              <span>VAT</span>
              <span>{money(price.vat)}</span>
            </div>
          </>
        )}
        <div className="flex justify-between font-extrabold mt-1">
          <span>Total{price.inclusive ? ', including VAT' : ''}</span>
          <span>{money(price.total)}</span>
        </div>
      </div>
      {product.test && <Alert tone="info" title="Test mode">Order as a takeaway will. No real money is taken.</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      <button type="button" className={btn.primary} disabled={!!missing || busy || disabled} onClick={onPay}>
        {busy ? 'One moment…' : product.test ? 'Place a test order' : `Pay ${money(price.total)}`}
      </button>
      {missing && <p className="text-[12.5px] text-muted text-center -mt-2">{missing} to continue.</p>}
    </aside>
  );
}
