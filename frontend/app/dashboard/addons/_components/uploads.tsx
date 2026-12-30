'use client';

import { useState } from 'react';
import { CloseIcon, TrashIcon, UploadIcon } from '@/components/icons';
import { btn } from '@/components/ui';
import type { AddonFile } from '@/lib/addons';
import { assetUrl, errorMessage, upload } from '@/lib/api';
import { plural } from '@/lib/format';

export const PHOTO_TYPES = 'image/jpeg,image/png,image/webp';
// As the API's UPLOAD_BYTES
export const MAX_MB = 15;

export type UploadKind = 'photo' | 'logo' | 'menu';
export type Uploads = ReturnType<typeof useUploads>;

/** The files an owner adds to an order or an answer, sent one at a time so one that fails doesn't lose the others. */
export function useUploads(businessId: string) {
  const [files, setFiles] = useState<AddonFile[]>([]);
  const [uploading, setUploading] = useState<UploadKind | null>(null);
  const [error, setError] = useState<string | null>(null);

  const add = async (kind: UploadKind, picked: File[]) => {
    setUploading(kind);
    setError(null);
    for (const file of picked) {
      try {
        if (file.size > MAX_MB * 1024 * 1024) throw new Error(`it’s bigger than ${MAX_MB} MB`);
        const saved = await upload<AddonFile>(`/businesses/${businessId}/addons/files`, file, { kind });
        // One logo; as many as they like of the rest
        setFiles((all) => [...all.filter((f) => kind !== 'logo' || f.kind !== 'logo'), saved]);
      } catch (err) {
        setError(`${file.name} wasn’t added: ${errorMessage(err)}`);
      }
    }
    setUploading(null);
  };
  const of = (kind: UploadKind) => files.filter((f) => f.kind === kind);
  return { of, ids: (kind: UploadKind) => of(kind).map((f) => f._id), uploading, error, add, remove: (id: string) => setFiles((all) => all.filter((f) => f._id !== id)) };
}

/** Square photos with a place to add more. */
export function PhotoUploads({ uploads, max }: { uploads: Uploads; max: number }) {
  const photos = uploads.of('photo');
  const room = max - photos.length;
  return (
    <div className="grid grid-cols-3 @lg:grid-cols-5 gap-2.5 @lg:gap-3">
      {photos.map((photo) => (
        <div key={photo._id} className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={assetUrl(photo.url)} alt={photo.name} className="w-full aspect-square object-cover rounded-xl" />
          <button type="button" aria-label={`Remove ${photo.name}`} onClick={() => uploads.remove(photo._id)} className="tap-overlay absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-card/90 flex items-center justify-center cursor-pointer">
            <TrashIcon className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
      {room > 0 && (
        <label className={`aspect-square rounded-xl border-2 border-dashed border-line flex flex-col items-center justify-center gap-1 text-muted text-xs font-bold cursor-pointer hover:border-primary focus-within:border-primary ${uploads.uploading ? 'opacity-50 pointer-events-none' : ''}`}>
          <UploadIcon className="w-5 h-5" />
          {uploads.uploading === 'photo' ? 'Uploading…' : 'Add photos'}
          <input
            type="file"
            multiple
            accept={PHOTO_TYPES}
            className="sr-only"
            disabled={!!uploads.uploading}
            onChange={(e) => {
              const picked = [...(e.target.files ?? [])].slice(0, room);
              e.target.value = '';
              if (picked.length) void uploads.add('photo', picked);
            }}
          />
        </label>
      )}
    </div>
  );
}

/** Pages of a menu: a PDF, or photos of it. */
export function MenuUploads({ uploads, max }: { uploads: Uploads; max: number }) {
  const menus = uploads.of('menu');
  const room = max - menus.length;
  return (
    <div className="flex flex-col items-start gap-2">
      {menus.map((file) => (
        <span key={file._id} className="flex items-center gap-2 max-w-full bg-surface rounded-xl pl-4 pr-1.5 py-1.5 text-sm font-semibold">
          <span className="truncate">{file.name}</span>
          <button type="button" aria-label={`Remove ${file.name}`} onClick={() => uploads.remove(file._id)} className="tap-overlay relative w-7 h-7 flex-none rounded-full flex items-center justify-center text-muted hover:text-danger cursor-pointer">
            <CloseIcon className="w-3.5 h-3.5" />
          </button>
        </span>
      ))}
      {room > 0 && (
        <label className={`${btn.secondary} focus-within:ring-2 focus-within:ring-primary ${uploads.uploading ? 'opacity-50 pointer-events-none' : ''}`}>
          <UploadIcon className="w-4 h-4" /> {uploads.uploading === 'menu' ? 'Uploading…' : menus.length ? 'Add another page' : 'Upload your menu'}
          <input
            type="file"
            multiple
            accept={`application/pdf,${PHOTO_TYPES}`}
            className="sr-only"
            disabled={!!uploads.uploading}
            onChange={(e) => {
              const picked = [...(e.target.files ?? [])].slice(0, room);
              e.target.value = '';
              if (picked.length) void uploads.add('menu', picked);
            }}
          />
        </label>
      )}
      <span className="text-[12.5px] text-muted">
        A PDF, or photos of it. Up to {plural(max, 'file')}, {MAX_MB} MB each.
      </span>
    </div>
  );
}
