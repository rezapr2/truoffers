'use client';

import { useState, type ReactNode } from 'react';
import { errorMessage, upload } from '@/lib/api';
import BusinessLogo from './BusinessLogo';
import { btn } from './ui';

/** A takeaway's round logo, as customers see it, with Upload or Replace and Remove. `value` is the uploaded URL, or empty for none. */
export default function LogoUpload({ name, value, onChange, note }: { name?: string; value?: string; onChange: (url: string) => void; note?: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pick(file: File) {
    setBusy(true);
    setError(null);
    try {
      onChange((await upload<{ url: string }>('/uploads/image', file)).url);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-4">
      <BusinessLogo business={{ name: name?.trim() || undefined, logoUrl: value || undefined }} size="lg" className="ring-0" />
      <div className="flex flex-col gap-1.5 min-w-0">
        <div className="flex items-center gap-3">
          <label className={`${btn.small} focus-within:ring-2 focus-within:ring-primary ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
            {busy ? 'Uploading…' : value ? 'Replace' : 'Upload'}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                // Cleared, so the same file can be picked again after Remove
                e.target.value = '';
                if (file) void pick(file);
              }}
            />
          </label>
          {value && (
            <button type="button" className="text-[13px] font-bold text-muted hover:text-danger cursor-pointer" onClick={() => onChange('')}>
              Remove
            </button>
          )}
        </div>
        {note && <span className="text-[12.5px] font-bold text-ink-soft leading-snug">{note}</span>}
        <span className="text-[12.5px] text-muted leading-snug">Square JPEG, PNG or WebP, at least 400×400. Without one, customers see the first letter.</span>
        {error && <span className="text-[12.5px] font-bold text-danger">{error}</span>}
      </div>
    </div>
  );
}
