'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { btn, Card, SectionTitle } from '@/components/ui';
import { priceLabel, type ContentForm } from '@/lib/addons';
import { useBusiness } from '@/lib/business-context';
import { plural } from '@/lib/format';
import { useApi } from '@/lib/hooks';

/** The social post and promo video, for owners. Nothing while neither is on sale. `offerId`: the offer the form starts with. */
export default function ContentProducts({ offerId, title, children, className = '' }: { offerId?: string; title: string; children: ReactNode; className?: string }) {
  const { business, manage, isOwner } = useBusiness();
  const { data } = useApi<ContentForm>(business && (isOwner || manage?.myRole === 'staff_override') ? `/businesses/${business._id}/addons/content` : null);
  if (!data?.verified || !data.products.length) return null;
  return (
    <section className={className}>
      <SectionTitle className="mb-1!">{title}</SectionTitle>
      <p className="text-sm text-muted mb-4">{children}</p>
      <div className="grid @2xl:grid-cols-2 gap-4">
        {data.products.map((p) => (
          <Card key={p.key} className="flex flex-col gap-2">
            <h3 className="font-display text-lg font-extrabold">{p.name}</h3>
            <p className="text-sm text-muted">{p.description}</p>
            {p.deliveryDays && <p className="text-sm font-semibold">Ready to check in {plural(p.deliveryDays, 'working day')}</p>}
            <div className="mt-auto pt-2 flex items-center justify-between gap-3 flex-wrap">
              <span className="font-display text-lg font-extrabold">{priceLabel(p.price)}</span>
              <Link href={`/dashboard/addons/content?product=${p.key}${offerId ? `&offer=${offerId}` : ''}`} className={btn.secondary}>
                Order
              </Link>
            </div>
          </Card>
        ))}
      </div>
    </section>
  );
}
