'use client';

import Link from 'next/link';
import { btn, Card } from '@/components/ui';
import type { AddonPrice, OrderingNeed } from '@/lib/addons';
import { useBusiness } from '@/lib/business-context';
import { money } from '@/lib/format';
import { useApi } from '@/lib/hooks';

type Offered = { reason: null } | (OrderingNeed & { name: string; per: string; price: AddonPrice });

/** On the dashboard's home: the Foodbell ordering website, for a takeaway with no ordering link or a broken one. */
export default function OrderingWebsiteCard() {
  const { business, isOwner } = useBusiness();
  const { data } = useApi<Offered>(business ? `/businesses/${business._id}/addons/ordering-website` : null);
  if (!data?.reason) return null;
  const broken = data.reason === 'broken_link';
  const { price } = data;
  return (
    <Card>
      <h2 className="font-display text-lg font-extrabold">{broken ? 'Your order link isn’t working' : 'Customers can’t order from you online'}</h2>
      <p className="text-sm text-muted mt-1.5 wrap-anywhere">
        {broken ? `${data.url} didn’t open when we checked it.` : 'Your listing has no ordering link.'} Fix it in your profile, or get your own ordering website from Foodbell for{' '}
        {price.inclusive ? `${money(price.total)} a month including VAT` : `${money(price.amount)} a month${price.vat ? ' + VAT' : ''}`}.
      </p>
      <div className="flex gap-2 flex-wrap mt-4">
        {isOwner && (
          <Link href="/dashboard/addons" className={btn.smallPrimary}>
            See the website
          </Link>
        )}
        <Link href="/dashboard/profile" className={btn.small}>
          {broken ? 'Fix my link' : 'Add a link'}
        </Link>
      </div>
    </Card>
  );
}
