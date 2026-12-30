'use client';

import { useState } from 'react';
import { btn, Card, Feedback, Modal, SectionTitle } from '@/components/ui';
import { api } from '@/lib/api';
import { date } from '@/lib/format';
import { useAction } from '@/lib/hooks';
import type { Work } from './page-draft';

/** The printed QR poster: made from the template, then posted to the shop. */
export default function PosterStep({ order, open, onChanged }: { order: Work['order']; open: boolean; onChanged: (work: Work) => void }) {
  const action = useAction();
  const [asking, setAsking] = useState(false);
  const posted = async () => {
    const next = await action.run('poster', () => api<Work>(`/admin/addons/orders/${order._id}/setup/poster-sent`, { method: 'POST' }));
    setAsking(false);
    if (next) onChanged(next);
  };
  return (
    <Card className="flex flex-col gap-4 text-sm">
      <SectionTitle className="mb-0!">QR poster</SectionTitle>
      <Feedback error={action.error} />
      <div>
        <div className="text-[12px] font-bold text-muted mb-0.5">Post it to</div>
        <p className="whitespace-pre-wrap wrap-anywhere">{order.deliveryAddress ?? 'No address given'}</p>
      </div>
      <div className="flex gap-2 flex-wrap">
        <a href={`/admin/addons/poster/${order._id}`} target="_blank" className={btn.small}>
          Open the poster
        </a>
        {open && !order.posterSentAt && (
          <button type="button" className={btn.small} onClick={() => setAsking(true)}>
            Mark as posted
          </button>
        )}
      </div>
      {order.posterSentAt && <p className="text-muted">Posted {date(order.posterSentAt)}.</p>}
      <Modal
        open={asking}
        onClose={() => setAsking(false)}
        title="Is the poster in the post?"
        footer={
          <>
            <button type="button" className={btn.secondary} onClick={() => setAsking(false)}>
              Not yet
            </button>
            <button type="button" className={btn.primary} disabled={!!action.busy} onClick={() => void posted()}>
              Yes, it’s posted
            </button>
          </>
        }
      >
        <p className="text-sm text-muted">We’ll email the owner{order.ownerApprovedAt ? ' and close the order' : ''}.</p>
      </Modal>
    </Card>
  );
}
