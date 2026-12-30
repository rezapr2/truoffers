'use client';

import Link from 'next/link';
import { useState } from 'react';
import AddonFilePreview from '@/components/AddonFilePreview';
import { DownloadIcon } from '@/components/icons';
import { Alert, btn, Card, Feedback, Field, inputClass, Modal, Toggle } from '@/components/ui';
import type { ContentOrder } from '@/lib/addons';
import { api, assetUrl } from '@/lib/api';
import { useAction } from '@/lib/hooks';

/** The finished file, with what the owner can do about it: approve it or ask for changes, and download it after that. */
export default function FinishedFile({ order, onChanged }: { order: ContentOrder; onChanged: (order: ContentOrder) => void }) {
  const action = useAction();
  const [asking, setAsking] = useState<'approve' | 'changes' | null>(null);
  const [social, setSocial] = useState(false);
  const [text, setText] = useState('');
  const file = order.file!;
  const waiting = order.status === 'ready_to_check';
  const done = order.status === 'done';
  const thing = order.productKey === 'promo_video' ? 'video' : 'post';

  const send = async (path: string, body: object, notice: string) => {
    const next = await action.run(path, () => api<ContentOrder>(`/addon-orders/${order._id}/${path}`, { method: 'POST', body: JSON.stringify(body) }), notice);
    if (next) {
      setAsking(null);
      onChanged(next);
    }
  };
  const ask = (what: 'approve' | 'changes') => {
    action.setError(null);
    setAsking(what);
  };

  return (
    <Card className="flex flex-col gap-5 min-w-0">
      {!asking && <Feedback error={action.error} notice={action.notice} />}
      <AddonFilePreview file={file} />
      {file.note && (
        <div>
          <div className="text-[12px] font-bold text-muted mb-1">From our team</div>
          <p className="text-sm whitespace-pre-wrap wrap-anywhere">{file.note}</p>
        </div>
      )}
      {waiting && (
        <>
          <div className="flex gap-3 flex-wrap">
            <button type="button" className={btn.primary} disabled={!!action.busy} onClick={() => ask('approve')}>
              Approve
            </button>
            {!order.changeRequest && (
              <button type="button" className={btn.secondary} disabled={!!action.busy} onClick={() => ask('changes')}>
                Ask for changes
              </button>
            )}
          </div>
          <p className="text-[12.5px] text-muted -mt-2">
            {order.changeRequest ? (
              <>
                You’ve used your round of changes. If something is still wrong, <Link href="/dashboard/support" className={btn.link}>contact us</Link>.
              </>
            ) : (
              'One round of changes is included. You can download it once you approve it.'
            )}
          </p>
        </>
      )}
      {done && (
        <>
          <a href={assetUrl(file.downloadUrl)} className={`${btn.primary} self-start`}>
            <DownloadIcon className="w-4 h-4" /> Download
          </a>
          <div className="border-t border-line pt-5">
            <Toggle
              checked={!!order.social.allowed}
              disabled={!!action.busy}
              onChange={(allowed) => void send('social', { allowed }, allowed ? 'Thank you. We may post it too.' : 'Saved. We won’t post it.')}
              label={order.social.question}
              hint="Optional. You can change this at any time."
            />
          </div>
        </>
      )}

      <Modal
        open={asking === 'approve'}
        onClose={() => setAsking(null)}
        title={`Approve this ${thing}?`}
        footer={
          <>
            <button type="button" className={btn.secondary} onClick={() => setAsking(null)}>
              Not yet
            </button>
            <button type="button" className={btn.primary} disabled={!!action.busy} onClick={() => void send('approve', { fileId: file._id, social }, 'Approved. It’s ready to download.')}>
              Approve
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-5">
          <p className="text-sm text-muted">It’s final after this, so check the prices, dates and names first.</p>
          <Toggle checked={social} onChange={setSocial} label={order.social.question} hint="Optional. We only do it if you say yes, and you can change this later." />
          {action.error && <Alert tone="danger">{action.error}</Alert>}
        </div>
      </Modal>
      <Modal
        open={asking === 'changes'}
        onClose={() => setAsking(null)}
        title="What should we change?"
        footer={
          <>
            <button type="button" className={btn.secondary} onClick={() => setAsking(null)}>
              Cancel
            </button>
            <button type="button" className={btn.primary} disabled={!!action.busy || text.trim().length < 3} onClick={() => void send('changes', { fileId: file._id, text }, 'Sent. We’ll tell you when the new version is ready.')}>
              Send
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Your changes" hint="Your order includes one round, so please list everything.">
            <textarea className={`${inputClass} min-h-32`} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          {action.error && <Alert tone="danger">{action.error}</Alert>}
        </div>
      </Modal>
    </Card>
  );
}
