'use client';

import { useState } from 'react';
import { btn, Card, Feedback, Modal, SectionTitle, StatusPill } from '@/components/ui';
import { api } from '@/lib/api';
import { plural } from '@/lib/format';
import { useAction } from '@/lib/hooks';
import { offerTerms, priceText, shownPrice } from '@/lib/offer-display';
import type { Offer } from '@/lib/types';
import type { Work } from './page-draft';

/** The offers we write for them: drafts until they approve, and no more than their plan has room for. */
export default function SetupOffers({ work, locked, onEdit, onChanged }: { work: Work; locked: boolean; onEdit: (offer: Offer | null) => void; onChanged: (work: Work) => void }) {
  const action = useAction();
  const [removing, setRemoving] = useState<Offer | null>(null);
  const { order, offers, plan } = work;
  const left = plan.room === null ? null : Math.max(0, plan.room - offers.filter((o) => o.status === 'draft').length);

  const remove = async (offer: Offer) => {
    const next = await action.run('remove', () => api<Work>(`/admin/addons/orders/${order._id}/setup/offers/${offer._id}`, { method: 'DELETE' }));
    setRemoving(null);
    if (next) onChanged(next);
  };

  return (
    <Card className="flex flex-col gap-4">
      <SectionTitle className="mb-0!">Offers</SectionTitle>
      <Feedback error={action.error} />
      {offers.length > 0 && (
        <ul className="grid md:grid-cols-2 gap-3">
          {offers.map((offer) => {
            const price = shownPrice(offer);
            return (
              <li key={offer._id} className="border border-line rounded-2xl p-4 flex flex-col gap-1.5 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <span className="font-display text-base font-extrabold text-primary">{offer.displayLabel}</span>
                  <StatusPill status={offer.status} />
                </div>
                <div className="font-bold wrap-anywhere">
                  {offer.title}
                  {price !== undefined && ` · ${priceText(price)}`}
                </div>
                <p className="text-muted">
                  {offerTerms(offer)
                    .map((term) => `${term.label}: ${term.value}`)
                    .join(' · ')}
                </p>
                {!locked && offer.status === 'draft' && (
                  <div className="flex gap-2 mt-1.5">
                    <button type="button" className={btn.small} onClick={() => onEdit(offer)}>
                      Edit
                    </button>
                    <button type="button" className={btn.small} disabled={!!action.busy} onClick={() => setRemoving(offer)}>
                      Remove
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!locked && (
        <div className="flex items-center gap-x-4 gap-y-2 flex-wrap">
          <button type="button" className={btn.secondary} disabled={left === 0} onClick={() => onEdit(null)}>
            Write an offer
          </button>
          {left !== null && <span className="text-[12.5px] text-muted">{left ? `The ${plan.name} plan has room for ${plural(left, 'more live offer')}.` : `The ${plan.name} plan has no room for another live offer.`}</span>}
        </div>
      )}
      <Modal
        open={!!removing}
        onClose={() => setRemoving(null)}
        title="Remove this offer?"
        footer={
          <>
            <button type="button" className={btn.secondary} onClick={() => setRemoving(null)}>
              Keep it
            </button>
            <button type="button" className={btn.danger} disabled={!!action.busy} onClick={() => removing && void remove(removing)}>
              Remove
            </button>
          </>
        }
      >
        <p className="text-sm">{removing?.title}</p>
      </Modal>
    </Card>
  );
}
