'use client';

import Link from 'next/link';
import { Alert, btn, Card } from '@/components/ui';
import { listGaps, priceLabel, type SetupForm } from '@/lib/addons';
import { useBusiness } from '@/lib/business-context';
import { useApi } from '@/lib/hooks';

/** On the dashboard's home: finishing the page for them, while something is missing from it, or the setup we're working on. */
export default function SetupCard() {
  const { business, isOwner } = useBusiness();
  const { data } = useApi<SetupForm>(business && isOwner ? `/businesses/${business._id}/addons/setup` : null);
  if (!data) return null;
  const { product, order, missing } = data;
  if (order) {
    const check = order.status === 'ready_to_check';
    const theirs = check || order.status === 'waiting_for_owner';
    return (
      <Alert
        tone={theirs ? 'warning' : 'info'}
        title={check ? 'Your page is ready to check' : theirs ? 'We need something from you to set up your page' : 'We’re setting up your page'}
        action={
          <Link href={`/dashboard/addons/orders/${order._id}`} className={theirs ? btn.smallPrimary : btn.small}>
            {check ? 'Check it' : theirs ? 'Answer' : 'See your order'}
          </Link>
        }
      >
        {check ? 'Nothing goes live until you approve it.' : theirs ? 'We’ll carry on as soon as you answer.' : 'We’ll email you when it’s ready to check.'}
      </Alert>
    );
  }
  if (!product || !data.verified || !missing.length) return null;
  return (
    <Card>
      <h2 className="font-display text-lg font-extrabold">Want us to finish your page?</h2>
      <p className="text-sm text-muted mt-1.5">
        It still needs {listGaps(missing)}. We can add them for you, write your first offers and post you a printed QR poster, for {priceLabel(product.price)}.
      </p>
      <div className="flex gap-2 flex-wrap mt-4">
        <Link href="/dashboard/addons/setup" className={btn.smallPrimary}>
          Set it up for me
        </Link>
        <Link href={missing.every((gap) => gap === 'offers') ? '/dashboard/offers/new' : '/dashboard/profile'} className={btn.small}>
          I’ll do it myself
        </Link>
      </div>
    </Card>
  );
}
