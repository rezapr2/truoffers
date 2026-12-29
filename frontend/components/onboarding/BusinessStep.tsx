'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, ApiError, errorMessage } from '@/lib/api';
import { ADD_FORM_KEY, claimHelpHref, readLocal, writeLocal } from '@/lib/onboarding';
import { useSite } from '@/lib/site';
import type { Business, Category } from '@/lib/types';
import OpeningHoursFields from '../OpeningHoursFields';
import BusinessLogo from '../BusinessLogo';
import VerifiedBadge from '../VerifiedBadge';
import { Alert, btn, Card, Field, inputClass, Toggle } from '../ui';
import { PlusIcon, SearchIcon } from '../icons';

export type BusinessChoice = { businessId: string } | { business: Record<string, unknown>; confirmNotDuplicate?: boolean } | { foodbellStore: string };

interface Duplicate {
  _id: string;
  name: string;
  town?: string;
  postcode: string;
  address?: string;
  status: string;
}

const EMPTY_FORM = { name: '', postcode: '', town: '', address: '', phone: '', website: '', orderUrl: '', description: '', categories: [] as string[], delivery: true, collection: true };
type AddForm = typeof EMPTY_FORM & { hours?: Record<string, string> };

/** Step 1: find the listing to claim, or add a takeaway that isn't listed. */
export default function BusinessStep({
  initialQuery = '',
  adding,
  onAdding,
  onChoose,
}: {
  initialQuery?: string;
  /** Showing the form for a takeaway that isn't listed. The page's title follows it. */
  adding: boolean;
  onAdding: (adding: boolean) => void;
  onChoose: (choice: BusinessChoice) => Promise<void>;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<Business[] | null>(null);
  const [confirm, setConfirm] = useState<Business | null>(null);
  // Chosen, but the listing has no number to send a code to
  const [noPhone, setNoPhone] = useState<Business | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const site = useSite();

  async function search(e?: React.FormEvent) {
    e?.preventDefault();
    if (!query.trim()) return;
    setBusy(true);
    setError(null);
    try {
      setResults((await api<{ items: Business[] }>(`/businesses?q=${encodeURIComponent(query.trim())}&limit=20`)).items);
    } catch (err) {
      setError(errorMessage(err, 'Search failed'));
    } finally {
      setBusy(false);
    }
  }

  // A name passed in the link (e.g. from a listing) searches straight away
  useEffect(() => {
    if (!initialQuery) return;
    const t = setTimeout(() => void search(), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on arrival
  }, []);

  async function choose(businessId: string) {
    setBusy(true);
    setError(null);
    setNoPhone(null);
    try {
      await onChoose({ businessId });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'no_listing_phone') setNoPhone(results?.find((b) => b._id === businessId) ?? null);
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (adding) return <AddBusinessForm onBack={() => onAdding(false)} onChoose={onChoose} onPickExisting={choose} />;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="font-display text-2xl font-extrabold">Find your takeaway</h2>
        <p className="text-sm text-muted mt-1">Search by name or postcode. Many takeaways are already listed and just need claiming.</p>
      </div>
      {site?.foodbellVerification && <FoodbellShortcut onChoose={onChoose} />}
      {error && (
        <Alert tone="danger" action={noPhone && <Link href={claimHelpHref(noPhone)} className={btn.small}>Contact us</Link>}>
          {error}
        </Alert>
      )}
      <form onSubmit={search} className="flex gap-2 bg-card border border-line rounded-full p-1.5 pl-5 items-center field-shell">
        <SearchIcon className="w-5 h-5 text-muted flex-none" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Takeaway name or postcode"
          placeholder="e.g. Bella Napoli or LS6 1AA"
          className="flex-1 min-w-0 border-none outline-none font-bold bg-transparent field-bare"
        />
        <button type="submit" disabled={busy} className="btn-soft text-sm font-bold px-6 py-3 rounded-full cursor-pointer disabled:opacity-60">
          Search
        </button>
      </form>

      {results && (
        <ul className="flex flex-col gap-3">
          {results.length === 0 && <li className="text-sm text-muted">No listings match. Add your takeaway below.</li>}
          {results.map((b) => {
            const level = b.verificationLevel ?? 0;
            return (
              <li key={b._id} className="bg-card border border-line rounded-2xl p-4 sm:p-5 flex items-center gap-4">
                <BusinessLogo business={b} className="ring-0" />
                <div className="flex-1 min-w-0">
                  <div className="font-extrabold truncate">{b.name}</div>
                  <div className="text-[13px] text-muted truncate">{[b.address, b.town, b.postcode].filter(Boolean).join(', ')}</div>
                  <VerifiedBadge level={level} className="text-[12px]" />
                </div>
                {level === 0 ? (
                  <button className={btn.primary} disabled={busy} onClick={() => choose(b._id)}>
                    This is mine
                  </button>
                ) : level === 1 ? (
                  <span className="text-[12.5px] font-bold text-[#7a5408] bg-sun-soft/70 px-2.5 py-1 rounded-full whitespace-nowrap">Claim in review</span>
                ) : (
                  <button className={btn.small} onClick={() => setConfirm(b)}>
                    This is mine
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {confirm && (
        <Alert
          tone="warning"
          title={`${confirm.name} is already verified`}
          action={
            <div className="flex gap-2">
              <button className={btn.small} disabled={busy} onClick={() => choose(confirm._id)}>
                Claim anyway
              </button>
              <button className={btn.small} onClick={() => setConfirm(null)}>
                Cancel
              </button>
            </div>
          }
        >
          If you prove access to its phone line, our team reviews who runs it and both owners are told. Changes to the listing pause meanwhile.
        </Alert>
      )}

      <Card className="flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="flex-1">
          <div className="font-extrabold">Can’t find your takeaway?</div>
          <div className="text-sm text-muted">Add it in two minutes. It stays hidden until we’ve checked it.</div>
        </div>
        <button onClick={() => onAdding(true)} className={`${btn.secondary} flex-none`}>
          <PlusIcon className="w-4 h-4" /> Add your takeaway
        </button>
      </Card>
    </div>
  );
}

/** Foodbell already knows the shop and its owner, so one line is enough to find it. */
function FoodbellShortcut({ onChoose }: { onChoose: (choice: BusinessChoice) => Promise<void> }) {
  const [store, setStore] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onChoose({ foodbellStore: store.trim() });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="bg-tint-blue rounded-2xl p-4 sm:p-5 flex flex-col gap-3">
      <div>
        <div className="font-extrabold">Already on Foodbell?</div>
        <p className="text-sm text-ink-soft">Nothing to fill in again. Find your store, enter the code we text you, and you’re verified.</p>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="flex flex-col sm:flex-row gap-2">
        <input
          required
          value={store}
          onChange={(e) => setStore(e.target.value)}
          aria-label="Shop phone number or Foodbell web address"
          placeholder="Shop phone or yourshop.foodbell.co.uk"
          maxLength={200}
          className={`${inputClass} flex-1`}
        />
        <button type="submit" disabled={busy || store.trim().length < 4} className={`${btn.primary} flex-none`}>
          {busy ? 'Finding…' : 'Use my Foodbell store'}
        </button>
      </div>
    </form>
  );
}

/** A takeaway that isn't listed. What's typed is kept, so coming back later doesn't start from scratch. */
function AddBusinessForm({
  onBack,
  onChoose,
  onPickExisting,
}: {
  onBack: () => void;
  onChoose: (choice: BusinessChoice) => Promise<void>;
  onPickExisting: (businessId: string) => Promise<void>;
}) {
  const [form, setForm] = useState<AddForm>(() => ({ ...EMPTY_FORM, ...(readLocal<AddForm>(ADD_FORM_KEY) ?? {}) }));
  const [categories, setCategories] = useState<Category[]>([]);
  const [duplicates, setDuplicates] = useState<Duplicate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof AddForm, value: unknown) => setForm((f) => ({ ...f, [key]: value }));
  const hours = form.hours ?? {};

  useEffect(() => {
    void api<Category[]>('/categories').then(setCategories).catch(() => {});
  }, []);
  useEffect(() => writeLocal(ADD_FORM_KEY, form), [form]);

  async function submit(confirmNotDuplicate = false) {
    setBusy(true);
    setError(null);
    try {
      const openingHours = Object.fromEntries(Object.entries(hours).filter(([, v]) => v.trim()));
      await onChoose({
        business: {
          name: form.name,
          postcode: form.postcode,
          phone: form.phone,
          categories: form.categories,
          delivery: form.delivery,
          collection: form.collection,
          town: form.town || undefined,
          address: form.address || undefined,
          website: form.website || undefined,
          orderUrl: form.orderUrl || undefined,
          description: form.description || undefined,
          openingHours: Object.keys(openingHours).length ? openingHours : undefined,
        },
        confirmNotDuplicate,
      });
      writeLocal(ADD_FORM_KEY, null);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'possible_duplicates') setDuplicates(err.data.duplicates as Duplicate[]);
      else setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (duplicates) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="font-display text-2xl font-extrabold">Is it one of these?</h2>
        <p className="text-sm text-muted">We found takeaways with the same phone number or a similar name at {form.postcode}. Claim yours instead of adding it twice.</p>
        {error && <Alert tone="danger">{error}</Alert>}
        {duplicates.map((d) => (
          <div key={d._id} className="flex items-center gap-4 border border-line rounded-2xl p-4">
            <div className="flex-1 min-w-0">
              <div className="font-extrabold">{d.name}</div>
              <div className="text-[13px] text-muted">{[d.address, d.town, d.postcode].filter(Boolean).join(', ')}</div>
            </div>
            {['active', 'unpublished'].includes(d.status) ? (
              <button className={btn.small} disabled={busy} onClick={() => onPickExisting(d._id).catch((err) => setError(errorMessage(err)))}>
                This is mine
              </button>
            ) : (
              <span className="text-[12px] text-muted">Being added by someone else</span>
            )}
          </div>
        ))}
        <div className="flex gap-3 flex-wrap">
          <button className={btn.primary} disabled={busy} onClick={() => submit(true)}>
            {busy ? 'Saving…' : 'None of these: add mine'}
          </button>
          <button className={btn.secondary} onClick={() => setDuplicates(null)}>
            Back to the form
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="flex flex-col gap-4"
    >
      <div>
        <h2 className="font-display text-2xl font-extrabold">Add your takeaway</h2>
        <p className="text-sm text-muted mt-1">It stays hidden until we’ve verified it. Next, we’ll text or call the shop number to check it’s yours.</p>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      <Field label="Takeaway name" required>
        <input required minLength={2} value={form.name} onChange={(e) => set('name', e.target.value)} className={inputClass} />
      </Field>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Postcode" required>
          <input required value={form.postcode} onChange={(e) => set('postcode', e.target.value.toUpperCase())} placeholder="M14 5TQ" className={inputClass} />
        </Field>
        <Field label="Town or city">
          <input value={form.town} onChange={(e) => set('town', e.target.value)} className={inputClass} />
        </Field>
      </div>
      <Field label="Address">
        <input value={form.address} onChange={(e) => set('address', e.target.value)} className={inputClass} />
      </Field>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Shop phone number" required hint="We send the verification code to this number.">
          <input required type="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="0161 224 0102" className={inputClass} />
        </Field>
        <Field label="Website">
          <input value={form.website} onChange={(e) => set('website', e.target.value)} placeholder="https://" className={inputClass} />
        </Field>
      </div>
      <Field label="Online ordering link" hint="Your own site, Foodbell, or another ordering provider.">
        <input value={form.orderUrl} onChange={(e) => set('orderUrl', e.target.value)} placeholder="https://" className={inputClass} />
      </Field>
      <Field label="Cuisines" hint="Pick up to 3.">
        <div className="flex gap-2 flex-wrap">
          {categories.map((c) => {
            const on = form.categories.includes(c._id);
            return (
              <button
                type="button"
                key={c._id}
                aria-pressed={on}
                onClick={() => set('categories', on ? form.categories.filter((x) => x !== c._id) : form.categories.length < 3 ? [...form.categories, c._id] : form.categories)}
                className={`text-sm font-bold px-3 py-1.5 rounded-full border cursor-pointer ${on ? 'bg-primary text-white border-primary' : 'border-line hover:border-primary'}`}
              >
                {c.emoji} {c.name}
              </button>
            );
          })}
        </div>
      </Field>
      <div className="flex gap-6 flex-wrap">
        <Toggle checked={form.delivery} onChange={(v) => set('delivery', v)} label="Delivery" />
        <Toggle checked={form.collection} onChange={(v) => set('collection', v)} label="Collection" />
      </div>
      <details className="bg-surface rounded-2xl px-4 py-3">
        <summary className="font-bold text-sm cursor-pointer">Opening hours (optional)</summary>
        <div className="mt-3">
          <OpeningHoursFields hours={hours} onChange={(next) => set('hours', next)} />
        </div>
      </details>
      <Field label="Short description">
        <textarea rows={3} value={form.description} onChange={(e) => set('description', e.target.value)} className={`${inputClass} resize-none`} />
      </Field>
      <div className="flex gap-3">
        <button type="button" onClick={onBack} className={btn.secondary}>
          Back to search
        </button>
        <button type="submit" disabled={busy} className={`${btn.primary} flex-1`}>
          {busy ? 'Saving…' : 'Continue'}
        </button>
      </div>
    </form>
  );
}
