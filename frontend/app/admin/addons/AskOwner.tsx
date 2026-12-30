'use client';

import { useState } from 'react';
import OrderMessages from '@/components/OrderMessages';
import { btn, Feedback, Field, inputClass, SectionTitle } from '@/components/ui';
import type { OrderMessage } from '@/lib/addons';
import { api } from '@/lib/api';
import { useAction } from '@/lib/hooks';

/** What we and the owner wrote to each other about an order, and a question when the team can't go on without them. */
export default function AskOwner({ orderId, messages, mayAsk, onAsked }: { orderId: string; messages: OrderMessage[]; mayAsk: boolean; onAsked: () => Promise<void> }) {
  const action = useAction();
  const [text, setText] = useState<string | null>(null);
  if (!messages.length && !mayAsk) return null;
  const send = async () => {
    const asked = await action.run('ask', () => api(`/admin/addons/orders/${orderId}/ask`, { method: 'POST', body: JSON.stringify({ text }) }), 'Sent. We’ll show their answer here.');
    if (!asked) return;
    setText(null);
    await onAsked();
  };
  return (
    <section className="flex flex-col gap-4">
      <SectionTitle className="mb-0!">Messages</SectionTitle>
      <Feedback error={action.error} notice={action.notice} />
      {messages.length > 0 && <OrderMessages messages={messages} reader="staff" />}
      {mayAsk &&
        (text === null ? (
          <button type="button" className={`${btn.secondary} self-start`} onClick={() => setText('')}>
            Ask the owner
          </button>
        ) : (
          <div className="bg-surface rounded-2xl p-4 flex flex-col gap-4">
            <Field label="What do you need from them?" hint="They get this by email, and can answer with text, photos or a menu.">
              <textarea autoFocus className={`${inputClass} min-h-24 bg-card`} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
            <div className="flex gap-3">
              <button type="button" className={btn.primary} disabled={!!action.busy || text.trim().length < 3} onClick={() => void send()}>
                {action.busy ? 'Sending…' : 'Send'}
              </button>
              <button type="button" className={btn.secondary} onClick={() => setText(null)}>
                Cancel
              </button>
            </div>
          </div>
        ))}
    </section>
  );
}
