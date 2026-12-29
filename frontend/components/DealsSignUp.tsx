'use client';

import { useEffect, useState } from 'react';
import { forgetDealsYes, isPostcode, rememberDealsYes, type DealsQuestion } from '@/lib/deal-alerts';
import { useApi } from '@/lib/hooks';
import { formatPostcode, useSavedLocation } from '@/lib/location';
import { Field, inputClass } from './ui';

/**
 * "Want alerts about deals near you?" on the sign-in and sign-up form: off until ticked, and apart from following a
 * takeaway and from our own newsletter. The answer is saved to the account once they are signed in.
 */
export default function DealsSignUp() {
  const { data: asked } = useApi<DealsQuestion>('/users/local-deals');
  const saved = useSavedLocation();
  const [yes, setYes] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);
  const postcode = typed ?? saved?.postcode ?? saved?.area ?? '';
  const known = isPostcode(postcode);

  useEffect(() => {
    if (yes && asked) rememberDealsYes({ wording: asked.wording, postcode: known ? formatPostcode(postcode) : undefined });
    else forgetDealsYes();
  }, [yes, asked, known, postcode]);

  if (!asked) return null;
  return (
    <div className="flex flex-col gap-3">
      <label className="flex items-start gap-3 text-[13.5px] font-semibold text-ink-soft cursor-pointer">
        <input type="checkbox" checked={yes} onChange={(e) => setYes(e.target.checked)} className="mt-0.5 w-4 h-4 flex-none accent-[var(--color-primary)]" />
        <span>
          <span className="block font-bold text-ink">{asked.question}</span>
          {asked.details}
        </span>
      </label>
      {yes && (
        <Field label="Your postcode" className="ml-7" error={typed && !known ? 'Enter a UK postcode, like LS6 1AA' : null} hint="So we know which takeaways are near you">
          <input autoComplete="postal-code" maxLength={8} value={postcode} onChange={(e) => setTyped(e.target.value)} placeholder="LS6 1AA" className={`${inputClass} uppercase`} />
        </Field>
      )}
    </div>
  );
}
