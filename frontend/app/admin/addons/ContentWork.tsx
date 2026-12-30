'use client';

import { useState } from 'react';
import AddonFilePreview from '@/components/AddonFilePreview';
import { DownloadIcon } from '@/components/icons';
import { Alert, btn, Detail, Feedback, Field, inputClass, SectionTitle } from '@/components/ui';
import { OPEN_WORK, type AddonFile, type AddonKey, type AddonOrderStatus, type OwnerSent } from '@/lib/addons';
import { assetUrl, upload } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useAction } from '@/lib/hooks';

/** What a post or video order has on top of the other orders (backend content-orders.service.ts). */
export interface ContentFields {
  files?: AddonFile[];
  rightsConfirmedAt?: string;
  changeRequest?: { text: string; at: string };
  ownerApprovedAt?: string;
  socialUse?: { allowed: boolean; at: string };
}

interface Props {
  order: ContentFields & { _id: string; productKey: AddonKey; status: AddonOrderStatus; ownerSent?: OwnerSent; businessId?: { name: string; logoUrl?: string } | null };
  onChanged: () => Promise<void>;
}

// As the API's RESULT_BYTES
const MAX_MB = 100;

/** The owner's photos, the finished file with its versions, and what the owner said about it. */
export default function ContentWork({ order, onChanged }: Props) {
  const action = useAction();
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState('');
  // A new input after each upload, or it would still show the last file
  const [round, setRound] = useState(0);
  const files = order.files ?? [];
  const photos = files.filter((f) => f.kind !== 'result');
  const versions = files.filter((f) => f.kind === 'result');
  const latest = versions.at(-1);
  const open = OPEN_WORK.includes(order.status);
  const changes = order.ownerSent === 'changes' && order.changeRequest;
  const video = order.productKey === 'promo_video';
  const tooBig = !!file && file.size > MAX_MB * 1024 * 1024;
  const profileLogo = !photos.some((p) => p.kind === 'logo') && order.businessId?.logoUrl;

  const send = async () => {
    const sent = await action.run('send', () => upload(`/admin/addons/orders/${order._id}/file`, file!, note.trim() ? { note } : {}), 'Sent. The owner has been told.');
    if (!sent) return;
    setFile(null);
    setNote('');
    setRound(round + 1);
    await onChanged();
  };

  return (
    <div className="flex flex-col gap-7 mb-7">
      {changes && (
        <Alert tone="warning" title="The owner asked for changes">
          <span className="whitespace-pre-wrap wrap-anywhere">{changes.text}</span>
        </Alert>
      )}

      <section>
        <SectionTitle className="mb-3!">Photos from the owner</SectionTitle>
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
          {profileLogo && (
            <a href={assetUrl(profileLogo)} target="_blank" rel="noopener noreferrer" className="text-[12px] font-bold">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={assetUrl(profileLogo)} alt="Logo on the listing" className="w-full aspect-square object-contain rounded-xl bg-surface mb-1" />
              Logo on listing
            </a>
          )}
          {photos.map((p) => (
            <a key={p._id} href={assetUrl(p.downloadUrl)} className="text-[12px] font-bold text-primary" title={p.name}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={assetUrl(p.url)} alt={p.name} className={`w-full aspect-square rounded-xl bg-surface mb-1 ${p.kind === 'logo' ? 'object-contain' : 'object-cover'}`} />
              {p.kind === 'logo' ? 'Logo' : 'Download'}
            </a>
          ))}
        </div>
        {!files.length && <p className="text-sm text-muted">None. This order is from before owners could send photos.</p>}
        {order.rightsConfirmedAt && <p className="text-[12.5px] text-muted mt-2">The owner confirmed they can use these on {dateTime(order.rightsConfirmedAt)}.</p>}
      </section>

      <section className="flex flex-col gap-4">
        <SectionTitle className="mb-0!">Finished {video ? 'video' : 'post'}</SectionTitle>
        <Feedback error={action.error} notice={action.notice} />
        {latest && <AddonFilePreview file={latest} />}
        {versions.length > 0 && (
          <ul className="flex flex-col gap-2 text-sm">
            {versions.map((v, i) => (
              <li key={v._id} className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="font-bold">Version {i + 1}</span> <span className="text-muted">· {dateTime(v.createdAt)}</span>
                  {v.note && <span className="block text-muted whitespace-pre-wrap wrap-anywhere">{v.note}</span>}
                </span>
                <a href={assetUrl(v.downloadUrl)} className={btn.small}>
                  <DownloadIcon className="w-4 h-4" /> Download
                </a>
              </li>
            ))}
          </ul>
        )}
        {open && (
          <div className="bg-surface rounded-2xl p-4 flex flex-col gap-4">
            <Field label={latest ? 'Upload a new version' : 'Upload the finished file'} hint={`${video ? 'An MP4 video' : 'A JPEG, PNG or WebP picture, or an MP4 video'}, up to ${MAX_MB} MB.`} error={tooBig ? `That file is bigger than ${MAX_MB} MB` : null}>
              <input
                key={round}
                type="file"
                accept={video ? 'video/mp4' : 'image/jpeg,image/png,image/webp,video/mp4'}
                className="text-sm file:mr-3 file:rounded-full file:border file:border-line file:bg-card file:px-3.5 file:py-1.5 file:text-[13px] file:font-bold file:cursor-pointer"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </Field>
            <Field label="Message to the owner (optional)" hint="For example, the words to post with it.">
              <textarea className={`${inputClass} min-h-20 bg-card`} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
            <button type="button" className={`${btn.primary} self-start`} disabled={!file || tooBig || !!action.busy} onClick={() => void send()}>
              {action.busy ? 'Uploading…' : 'Send to the owner'}
            </button>
          </div>
        )}
        {(order.ownerApprovedAt || order.socialUse || (order.changeRequest && !changes)) && (
          <dl>
            {order.changeRequest && !changes && (
              <Detail label="Changes asked for">
                <span className="whitespace-pre-wrap wrap-anywhere">{order.changeRequest.text}</span>
              </Detail>
            )}
            {order.ownerApprovedAt && <Detail label="Approved">By the owner, {dateTime(order.ownerApprovedAt)}</Detail>}
            {order.socialUse && <Detail label="Our social media">{order.socialUse.allowed ? 'Yes, we may post it' : 'No, don’t post it'}</Detail>}
          </dl>
        )}
      </section>
    </div>
  );
}
