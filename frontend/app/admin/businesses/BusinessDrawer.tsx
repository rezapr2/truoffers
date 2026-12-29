'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ChangeEvent } from 'react';
import { Alert, btn, Detail, Drawer, Feedback, Field, inputClass, Modal, SectionTitle, Spinner, StatusPill, Tabs, Tag, Toggle } from '@/components/ui';
import { api } from '@/lib/api';
import { can, useAuth } from '@/lib/auth-context';
import { useAction, useApi, useDebounced } from '@/lib/hooks';
import { date, dateTime, humanise, money } from '@/lib/format';
import BusinessLogo from '@/components/BusinessLogo';
import LogoUpload from '@/components/LogoUpload';
import HolidayHoursFields from '@/components/HolidayHoursFields';
import OpeningHoursFields, { editedHours } from '@/components/OpeningHoursFields';
import { holidayHoursFrom } from '@/lib/offer-display';
import type { Category, HolidayHours, HoursSource, Plan } from '@/lib/types';
import { AuditTrail, type AuditEntry } from '../_components/admin-ui';

interface BusinessDetail {
  business: {
    _id: string;
    name: string;
    slug: string;
    description?: string;
    address?: string;
    postcode: string;
    town?: string;
    phone?: string;
    email?: string;
    website?: string;
    orderUrl?: string;
    logoUrl?: string;
    logoSource?: 'website';
    delivery?: boolean;
    collection?: boolean;
    // How far from a customer's postcode it is shown; absent: defaultSearchRadiusMiles
    searchRadiusMiles?: number;
    openingHours?: Record<string, string>;
    openingHoursSource?: HoursSource;
    openingHoursCheckedAt?: string;
    holidayHours?: HolidayHours[];
    categories: { _id: string; name: string }[];
    verificationLevel: number;
    verifiedAt?: string;
    reverificationDueAt?: string;
    status: string;
    source?: string;
    frozen?: boolean;
    featured?: boolean;
    isFoodbellClient?: boolean;
    foodbell?: { storeId: string; domain?: string; status: 'connected' | 'disconnected'; connectedAt?: string; lastSyncAt?: string; lastSyncError?: string };
    trustScore: number;
    fhrsId?: string;
    fhrsRating?: string;
    fhrsRatingDate?: string;
    // Set when an admin picked the register entry by hand
    fhrsPickedPostcode?: string;
    suspendedAt?: string;
    suspensionReason?: string;
    suspensionReview?: { flaggedAt?: string; reason?: string; resolvedAt?: string; resolution?: string };
    mergedInto?: string;
    activeOfferCount: number;
    followerCount: number;
    createdAt: string;
    members: { userId: string; role: string; addedAt?: string; user?: { _id: string; name: string; email: string; status: string; lastLoginAt?: string } }[];
  };
  orderLinkCheck: string;
  defaultSearchRadiusMiles: number;
  offers: { _id: string; title: string; status: string; displayLabel: string; origin?: string; external?: { provider: string }; impressions: number; orderClicks: number; createdAt: string }[];
  subscription?: { _id: string; planKey: string; status: string; interval: string; price: number; comp?: boolean; currentPeriodEnd?: string; cancelAtPeriodEnd?: boolean };
  payments: { _id: string; number?: string; description?: string; total: number; status: string; createdAt: string }[];
  claims: { _id: string; status: string; kind: string; userId?: { name: string; email: string }; submittedAt?: string; decidedAt?: string; reasonCode?: string }[];
  reportCases: { _id: string; status: string; reportCount: number; offerId?: { title: string } }[];
  strikesInWindow: number;
  trail: AuditEntry[];
}

interface RegisterEntry {
  fhrsId: string;
  name: string;
  address: string;
  postcode?: string;
  rating?: string;
  ratingDate?: string;
}

const registerUrl = (fhrsId: string) => `https://ratings.food.gov.uk/business/${fhrsId}`;

/** "5", "Pass", or "Awaiting inspection" from the register's "AwaitingInspection". */
const ratingText = (rating?: string) => (rating ? humanise(rating.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()) : 'No rating');

const milesText = (miles: number) => `${miles} mile${miles === 1 ? '' : 's'}`;

const TABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'edit', label: 'Edit profile' },
  { value: 'team', label: 'Team & owner' },
  { value: 'offers', label: 'Offers' },
  { value: 'billing', label: 'Billing' },
  { value: 'history', label: 'History' },
] as const;
type Tab = (typeof TABS)[number]['value'];

const HOURS_FROM: Record<HoursSource, string> = { manual: 'Typed in', foodbell: 'From Foodbell', website: 'From their website', google: 'From Google' };

const LEVELS = [
  { value: 0, label: '0 · Listed, unclaimed' },
  { value: 1, label: '1 · Claim pending (drafts only)' },
  { value: 2, label: '2 · Verified' },
  { value: 3, label: '3 · Verified + trusted' },
];

type EditFields = Partial<Pick<BusinessDetail['business'], 'name' | 'description' | 'address' | 'postcode' | 'town' | 'phone' | 'email' | 'website' | 'orderUrl' | 'logoUrl' | 'delivery' | 'collection' | 'openingHours' | 'holidayHours'>> & { categories?: string[] };

function ProfileForm({
  initial,
  hoursSource,
  websiteLogo,
  onSubmit,
  busy,
  submitLabel,
}: {
  initial: EditFields;
  hoursSource?: HoursSource;
  // The logo, when the robot took it from the takeaway's website
  websiteLogo?: string;
  onSubmit: (fields: EditFields) => void;
  busy: boolean;
  submitLabel: string;
}) {
  const [form, setForm] = useState<EditFields>(initial);
  const { data: categories } = useApi<Category[]>('/categories');
  // Functional, so a logo that finishes uploading doesn't undo what was typed meanwhile
  const set = (key: keyof EditFields, value: unknown) => setForm((f) => ({ ...f, [key]: value }));
  const text = (key: keyof EditFields, label: string, required = false) => (
    <Field label={label} required={required}>
      <input className={inputClass} value={(form[key] as string) ?? ''} onChange={(e) => set(key, e.target.value)} />
    </Field>
  );
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ ...form, openingHours: editedHours(form.openingHours ?? {}, initial.openingHours) });
      }}
    >
      {text('name', 'Name', true)}
      <fieldset>
        <legend className="text-sm font-extrabold mb-2">Logo</legend>
        <LogoUpload
          name={form.name}
          value={form.logoUrl}
          onChange={(url) => set('logoUrl', url)}
          note={websiteLogo && form.logoUrl === websiteLogo ? 'Taken from their website. A logo you upload replaces it; one you remove isn’t taken again.' : undefined}
        />
      </fieldset>
      <Field label="Description">
        <textarea rows={3} className={inputClass} value={form.description ?? ''} onChange={(e) => set('description', e.target.value)} />
      </Field>
      {text('address', 'Address')}
      <div className="grid grid-cols-2 gap-4">
        {text('town', 'Town')}
        {text('postcode', 'Postcode', true)}
      </div>
      <div className="grid grid-cols-2 gap-4">
        {text('phone', 'Phone')}
        {text('email', 'Email')}
      </div>
      {text('website', 'Website')}
      {text('orderUrl', 'Order link')}
      <Field label="Categories" hint="Up to 5">
        <div className="flex gap-1.5 flex-wrap">
          {categories?.map((c) => {
            const on = form.categories?.includes(c._id);
            return (
              <button
                type="button"
                key={c._id}
                className={on ? btn.smallPrimary : btn.small}
                onClick={() => set('categories', on ? form.categories?.filter((id) => id !== c._id) : [...(form.categories ?? []), c._id].slice(0, 5))}
              >
                {c.name}
              </button>
            );
          })}
        </div>
      </Field>
      <div className="flex gap-6">
        <Toggle checked={form.delivery !== false} onChange={(v) => set('delivery', v)} label="Delivery" />
        <Toggle checked={form.collection !== false} onChange={(v) => set('collection', v)} label="Collection" />
      </div>
      <fieldset>
        <legend className="text-sm font-extrabold mb-2">Opening hours</legend>
        <OpeningHoursFields hours={form.openingHours ?? {}} source={hoursSource} onChange={(hours) => set('openingHours', hours)} />
      </fieldset>
      {/* Not for a new listing: those start with the usual hours */}
      {form.holidayHours && (
        <fieldset>
          <legend className="text-sm font-extrabold mb-2">Holiday hours</legend>
          <HolidayHoursFields value={form.holidayHours} postcode={form.postcode ?? ''} onChange={(hours) => set('holidayHours', hours)} />
        </fieldset>
      )}
      <div>
        <button className={btn.primary} disabled={busy || !form.name || !form.postcode}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

/** The register's entries at a postcode or street, for a takeaway it spells differently from us. */
function RegisterPicker({ id, postcode, current, picked, onPick }: { id: string; postcode: string; current?: string; picked: RegisterEntry | null; onPick: (entry: RegisterEntry | null) => void }) {
  const [name, setName] = useState('');
  const [place, setPlace] = useState(postcode);
  const query = useDebounced(new URLSearchParams({ name: name.trim(), place: place.trim() }).toString(), 500);
  const { data, error, loading } = useApi<RegisterEntry[]>(`/admin/businesses/${id}/hygiene/search?${query}`);
  const search = (set: (value: string) => void) => (e: ChangeEvent<HTMLInputElement>) => {
    set(e.target.value);
    onPick(null);
  };
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">
        The rating shows on the takeaway’s public page straight away and is kept up to date every night. Check the address before you confirm: it must be the same shop.
      </p>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Postcode or street">
          <input className={inputClass} value={place} onChange={search(setPlace)} />
        </Field>
        <Field label="Name on the register" hint="Leave empty to see every food business there.">
          <input className={inputClass} value={name} onChange={search(setName)} />
        </Field>
      </div>
      {error ? (
        <Alert tone="danger">{error}</Alert>
      ) : loading || !data ? (
        <Spinner label="Searching the register…" />
      ) : data.length === 0 ? (
        <p className="text-sm text-muted">Nothing on the register there. Try the street, or a shorter name.</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {data.map((entry) => (
            <li key={entry.fhrsId} className={`flex items-center gap-3 rounded-2xl pr-4 text-sm ${picked?.fhrsId === entry.fhrsId ? 'bg-tint-blue' : 'bg-surface hover:bg-tint-blue/60'}`}>
              <button type="button" aria-pressed={picked?.fhrsId === entry.fhrsId} onClick={() => onPick(entry)} className="flex-1 min-w-0 flex items-center gap-3 text-left pl-4 py-2.5 cursor-pointer">
                <span className="flex-1 min-w-0">
                  <span className="font-extrabold">{entry.name}</span> {entry.fhrsId === current && <Tag tone="info">Now</Tag>}
                  <span className="block text-[12.5px] text-muted font-semibold">{[entry.address, entry.postcode].filter(Boolean).join(', ')}</span>
                </span>
                <span className="font-extrabold">{ratingText(entry.rating)}</span>
              </button>
              <a href={registerUrl(entry.fhrsId)} target="_blank" rel="noopener noreferrer" className="text-primary font-bold" aria-label={`${entry.name} on food.gov.uk (opens in a new tab)`}>
                View ↗
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Spec: "Create, edit any field, merge duplicates, change owner, set verification level, suspend, impersonate (logged)." */
export function BusinessDrawer({ id, onClose, onChanged, onOpen }: { id: string; onClose: () => void; onChanged: () => void; onOpen: (id: string) => void }) {
  const { user, impersonate } = useAuth();
  const router = useRouter();
  const { data, error, reload } = useApi<BusinessDetail>(`/admin/businesses/${id}`);
  const plans = useApi<Plan[]>(can(user, 'billing.manage') ? '/billing/plans?audience=takeaway' : null);
  const action = useAction();
  const [tab, setTab] = useState<Tab>('overview');
  const [modal, setModal] = useState<null | 'level' | 'suspend' | 'flag' | 'resolve' | 'owner' | 'merge' | 'plan' | 'archive' | 'hygiene' | 'radius' | 'publish' | 'unpublish'>(null);
  const [text, setText] = useState('');
  const [level, setLevel] = useState(2);
  const [keepOwners, setKeepOwners] = useState(false);
  const [mergeQuery, setMergeQuery] = useState('');
  const [mergeInto, setMergeInto] = useState<{ _id: string; name: string } | null>(null);
  const [registerEntry, setRegisterEntry] = useState<RegisterEntry | null>(null);
  const [planForm, setPlanForm] = useState({ planKey: 'standard', interval: 'monthly', comp: true, months: 1 });
  const mergeSearch = useDebounced(mergeQuery);
  const mergeResults = useApi<{ items: { _id: string; name: string; postcode: string; town?: string }[] }>(modal === 'merge' && mergeSearch.length >= 2 ? `/admin/businesses?q=${encodeURIComponent(mergeSearch)}` : null);

  const b = data?.business;

  const refresh = async (result: unknown) => {
    if (result === undefined) return;
    setModal(null);
    setText('');
    await reload();
    onChanged();
  };

  const post = (path: string, body: object, success: string) =>
    action.run(path, () => api(`/admin/businesses/${id}${path}`, { method: 'POST', body: JSON.stringify(body) }), success).then(refresh);

  const viewAs = async () => {
    const session = await action.run('impersonate', () => api<{ accessToken: string; businessId: string }>(`/admin/businesses/${id}/impersonate`, { method: 'POST' }));
    if (!session) return;
    try {
      localStorage.setItem('truoffers_business', session.businessId);
    } catch {
      /* storage unavailable */
    }
    await impersonate(session.accessToken);
    router.push('/dashboard');
  };

  const automaticHygiene = () =>
    action
      .run('/hygiene', () => api<{ entry: RegisterEntry | null }>(`/admin/businesses/${id}/hygiene`, { method: 'DELETE' }), ({ entry }) => (entry ? `Matched to ${entry.name}` : 'No sure match on the register, so no rating shows'))
      .then(refresh);

  const modalBody = () => {
    switch (modal) {
      case 'level':
        return (
          <div className="flex flex-col gap-4">
            <Field label="Verification level" hint={b?.status === 'unpublished' && b.verificationLevel < 2 ? 'Verifying it (level 2 or 3) also puts it on the site.' : undefined}>
              <select className={inputClass} value={level} onChange={(e) => setLevel(Number(e.target.value))}>
                {LEVELS.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Why (kept in the audit log)">
              <textarea rows={3} className={inputClass} value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
          </div>
        );
      case 'suspend':
      case 'flag':
      case 'resolve':
        return (
          <Field
            label={modal === 'resolve' ? 'Resolution' : 'Reason'}
            hint={modal === 'suspend' ? 'The listing and its offers disappear from the site. The owner is emailed this reason.' : modal === 'flag' ? 'An admin will decide whether to suspend.' : undefined}
            required
          >
            <textarea rows={3} className={inputClass} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
        );
      case 'owner':
        return (
          <div className="flex flex-col gap-4">
            <Field label="New owner’s email" hint="They need a TruOffers account already." required>
              <input type="email" className={inputClass} value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
            <Toggle checked={keepOwners} onChange={setKeepOwners} label="Keep the current owners on the team" />
          </div>
        );
      case 'merge':
        return (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted">
              Offers, team, claims, followers and a paid plan move to the listing you pick. <strong>{b?.name}</strong> is archived and points there.
            </p>
            <Field label="Merge into">
              <input className={inputClass} placeholder="Search by name or postcode" value={mergeQuery} onChange={(e) => setMergeQuery(e.target.value)} />
            </Field>
            <div className="flex flex-col gap-1.5">
              {mergeResults.data?.items
                .filter((r) => r._id !== id)
                .map((r) => (
                  <button
                    key={r._id}
                    type="button"
                    onClick={() => setMergeInto(r)}
                    className={`text-left rounded-2xl px-4 py-2.5 text-sm cursor-pointer ${mergeInto?._id === r._id ? 'bg-tint-blue font-extrabold' : 'bg-surface font-bold hover:bg-tint-blue/60'}`}
                  >
                    {r.name} <span className="text-muted font-semibold">· {[r.town, r.postcode].filter(Boolean).join(' · ')}</span>
                  </button>
                ))}
            </div>
          </div>
        );
      case 'plan':
        return (
          <div className="flex flex-col gap-4">
            <Field label="Plan">
              <select className={inputClass} value={planForm.planKey} onChange={(e) => setPlanForm({ ...planForm, planKey: e.target.value })}>
                {(plans.data ?? []).map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Toggle checked={planForm.comp} onChange={(v) => setPlanForm({ ...planForm, comp: v })} label="Complimentary (no charge)" hint="Off: the business is charged through Stripe on its saved card." />
            {planForm.comp ? (
              <Field label="For how many months">
                <input type="number" min={1} max={36} className={inputClass} value={planForm.months} onChange={(e) => setPlanForm({ ...planForm, months: Number(e.target.value) })} />
              </Field>
            ) : (
              <Field label="Billing">
                <select className={inputClass} value={planForm.interval} onChange={(e) => setPlanForm({ ...planForm, interval: e.target.value })}>
                  <option value="monthly">Monthly</option>
                  <option value="annual">Annual</option>
                </select>
              </Field>
            )}
            <Field label="Note">
              <input className={inputClass} value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
          </div>
        );
      case 'hygiene':
        return (
          b && (
            <div className="flex flex-col gap-4">
              <Feedback error={action.error} />
              <RegisterPicker id={id} postcode={b.postcode} current={b.fhrsId} picked={registerEntry} onPick={setRegisterEntry} />
              {b.fhrsPickedPostcode && (
                <p className="text-sm">
                  This entry was picked by hand.{' '}
                  <button type="button" className={btn.link} disabled={!!action.busy} onClick={() => void automaticHygiene()}>
                    Match by name and postcode instead
                  </button>
                </p>
              )}
            </div>
          )
        );
      case 'radius':
        return (
          data && (
            <div className="flex flex-col gap-4">
              <Field
                label="Show within (miles)"
                hint="Customers whose postcode is within this distance of the takeaway see it and its offers in searches, and can get the app’s “new offer near you” alerts about it. It isn’t how far they deliver."
                required
              >
                <input type="number" min={0.5} max={50} step={0.5} className={inputClass} value={text} onChange={(e) => setText(e.target.value)} />
              </Field>
              {b?.searchRadiusMiles != null && (
                <p className="text-sm">
                  <button type="button" className={btn.link} disabled={!!action.busy} onClick={() => void post('/search-radius', { miles: null }, `Shown within ${milesText(data.defaultSearchRadiusMiles)}, the default`)}>
                    Go back to the default, {milesText(data.defaultSearchRadiusMiles)}
                  </button>
                </p>
              )}
            </div>
          )
        );
      case 'publish':
        return (
          <Field label="Who confirmed, and how" hint="The takeaway must have agreed to be listed. This is kept in the audit log." required>
            <input className={inputClass} maxLength={500} placeholder="e.g. Sana, the owner, by phone" value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
        );
      case 'unpublish':
        return (
          <div className="flex flex-col gap-4">
            <p className="text-sm">The takeaway and its offers leave the site and the sitemap. Nothing is deleted, and its owner can still claim it.</p>
            <Field label="Why (kept in the audit log)">
              <input className={inputClass} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
          </div>
        );
      case 'archive':
        return <p className="text-sm">The listing is hidden everywhere. Use this for closed takeaways; use merge for duplicates.</p>;
      default:
        return null;
    }
  };

  const confirm = () => {
    switch (modal) {
      case 'level':
        return post('/level', { level, note: text || undefined }, `Level set to ${level}`);
      case 'suspend':
        return post('/suspend', { reason: text }, 'Suspended');
      case 'flag':
        return post('/suspension-review', { reason: text }, 'Flagged for an admin to review');
      case 'resolve':
        return post('/suspension-review/resolve', { resolution: text }, 'Review closed');
      case 'owner':
        return post('/owner', { email: text, keepPreviousOwners: keepOwners }, 'Owner changed');
      case 'merge':
        return mergeInto && post('/merge', { intoId: mergeInto._id }, `Merged into ${mergeInto.name}`).then(() => onOpen(mergeInto._id));
      case 'hygiene':
        return registerEntry && post('/hygiene', { fhrsId: registerEntry.fhrsId }, `Food hygiene rating taken from ${registerEntry.name}`);
      case 'radius':
        return post('/search-radius', { miles: Number(text) }, `Shown within ${milesText(Number(text))}`);
      case 'publish':
        return post('/publish', { confirmation: text.trim() }, 'Published');
      case 'unpublish':
        return post('/unpublish', { note: text.trim() || undefined }, 'Unpublished');
      case 'archive':
        return post('/archive', {}, 'Archived');
      case 'plan':
        return action
          .run(
            'plan',
            () =>
              api(`/admin/billing/businesses/${id}/plan`, {
                method: 'POST',
                body: JSON.stringify({ ...planForm, months: planForm.comp ? planForm.months : undefined, note: text || undefined }),
              }),
            'Plan changed',
          )
          .then(refresh);
    }
  };

  const confirmDisabled =
    !!action.busy ||
    (['suspend', 'flag', 'publish'].includes(modal ?? '') && text.trim().length < 3) ||
    (modal === 'resolve' && text.trim().length < 2) ||
    (modal === 'owner' && !text.includes('@')) ||
    (modal === 'merge' && !mergeInto) ||
    (modal === 'hygiene' && !registerEntry) ||
    (modal === 'radius' && !(Number(text) >= 0.5 && Number(text) <= 50));

  const open = (m: typeof modal) => {
    setText('');
    if (m === 'level' && b) setLevel(b.verificationLevel);
    if (m === 'radius' && data) setText(String(data.business.searchRadiusMiles ?? data.defaultSearchRadiusMiles));
    if (m === 'hygiene') {
      setRegisterEntry(null);
      action.setError(null);
    }
    setModal(m);
  };

  const reviewOpen = b?.suspensionReview?.flaggedAt && !b.suspensionReview.resolvedAt;

  return (
    <Drawer
      open
      onClose={onClose}
      title={b?.name ?? 'Business'}
      subtitle={
        b && (
          <span className="flex items-center gap-2 flex-wrap">
            <StatusPill status={b.status} />
            <Tag tone={b.verificationLevel >= 2 ? 'good' : 'neutral'}>Level {b.verificationLevel}</Tag>
            {b.isFoodbellClient && <Tag tone="info">Foodbell partner</Tag>}
            {b.frozen && <Tag tone="bad">Frozen</Tag>}
            {b.status === 'active' && (
              <Link href={`/takeaway/${b.slug}`} target="_blank" className="text-primary font-bold">
                Public page ↗
              </Link>
            )}
          </span>
        )
      }
    >
      {error && <Alert tone="danger">{error}</Alert>}
      {!data || !b ? (
        !error && <Spinner />
      ) : (
        <div className="flex flex-col gap-5">
          <Tabs tabs={TABS} active={tab} onChange={setTab} />
          <Feedback error={action.error} notice={action.notice} />

          {tab === 'overview' && (
            <>
              {b.status === 'unpublished' && (
                <Alert tone="warning" title="Not on the site">
                  Customers can’t see this takeaway or its offers.{' '}
                  {b.verificationLevel >= 2 ? 'It goes back on when you publish it.' : 'It goes live when its owner’s claim is approved, or when you publish it because they confirmed.'}
                </Alert>
              )}
              {b.status === 'suspended' && (
                <Alert tone="danger" title={`Suspended ${date(b.suspendedAt)}`}>
                  {b.suspensionReason}
                </Alert>
              )}
              {reviewOpen && (
                <Alert tone="warning" title="Suspension review requested">
                  {b.suspensionReview?.reason}
                </Alert>
              )}
              {b.mergedInto && (
                <Alert tone="info" action={<button className={btn.small} onClick={() => onOpen(b.mergedInto!)}>Open</button>}>
                  Merged into another listing.
                </Alert>
              )}
              <dl>
                <Detail label="Logo">
                  <span className="flex items-center gap-3 flex-wrap">
                    <BusinessLogo business={{ name: b.name, logoUrl: b.logoUrl }} size="sm" className="ring-0" />
                    {!b.logoUrl && <span className="text-muted">None, so customers see the first letter</span>}
                    {b.logoUrl && b.logoSource === 'website' && <Tag tone="info">From their website</Tag>}
                    {can(user, 'business.edit') && (
                      <button className={btn.small} onClick={() => setTab('edit')}>
                        {b.logoUrl ? 'Change' : 'Add a logo'}
                      </button>
                    )}
                  </span>
                </Detail>
                <Detail label="Address">{[b.address, b.town, b.postcode].filter(Boolean).join(', ')}</Detail>
                <Detail label="Shown within">
                  <span className="flex items-center gap-x-3 gap-y-1.5 flex-wrap">
                    <span>
                      {milesText(b.searchRadiusMiles ?? data.defaultSearchRadiusMiles)} of a customer’s postcode{b.searchRadiusMiles == null && ' (default)'}
                    </span>
                    {can(user, 'business.manage') && (
                      <button className={btn.small} onClick={() => open('radius')}>
                        Change
                      </button>
                    )}
                  </span>
                </Detail>
                <Detail label="Phone">{b.phone ?? '—'}</Detail>
                <Detail label="Email">{b.email ?? '—'}</Detail>
                <Detail label="Website">{b.website ?? '—'}</Detail>
                <Detail label="Order link">
                  <span className="break-all">{b.orderUrl ?? '—'}</span> <Tag tone={['own_domain', 'ordering_provider'].includes(data.orderLinkCheck) ? 'good' : data.orderLinkCheck === 'none' ? 'neutral' : 'bad'}>{humanise(data.orderLinkCheck)}</Tag>
                </Detail>
                {b.foodbell && (
                  <Detail label="Foodbell">
                    <Tag tone={b.foodbell.status === 'connected' ? 'good' : 'neutral'}>{humanise(b.foodbell.status)}</Tag> {b.foodbell.domain ?? b.foodbell.storeId} · last sync {dateTime(b.foodbell.lastSyncAt)}
                    {b.foodbell.lastSyncError && <div className="text-danger text-[13px] font-bold mt-1">{b.foodbell.lastSyncError}</div>}
                  </Detail>
                )}
                <Detail label="Categories">{b.categories.map((c) => c.name).join(', ') || '—'}</Detail>
                <Detail label="Verified">
                  {b.verifiedAt ? `${date(b.verifiedAt)} · re-check due ${date(b.reverificationDueAt)}` : 'No'}
                </Detail>
                <Detail label="Source">{humanise(b.source)}</Detail>
                <Detail label="Trust score">{b.trustScore}</Detail>
                <Detail label="Opening hours">
                  {b.openingHours && Object.values(b.openingHours).some(Boolean) ? `${HOURS_FROM[b.openingHoursSource ?? 'manual']}${b.openingHoursCheckedAt ? ` · checked ${date(b.openingHoursCheckedAt)}` : ''}` : 'Not known'}
                </Detail>
                <Detail label="Food hygiene">
                  <span className="flex items-center gap-x-3 gap-y-1.5 flex-wrap">
                    {b.fhrsId ? (
                      <span>
                        {ratingText(b.fhrsRating)}
                        {b.fhrsRatingDate && ` · inspected ${date(b.fhrsRatingDate)}`} ·{' '}
                        <a href={registerUrl(b.fhrsId)} target="_blank" rel="noopener noreferrer" className="text-primary font-bold">
                          Register ↗
                        </a>
                      </span>
                    ) : (
                      'Not matched to the register'
                    )}
                    {b.fhrsPickedPostcode && <Tag tone="info">Picked by hand</Tag>}
                    {can(user, 'business.manage') && (
                      <button className={btn.small} onClick={() => open('hygiene')}>
                        {b.fhrsId ? 'Change' : 'Pick from the register'}
                      </button>
                    )}
                  </span>
                </Detail>
                <Detail label="Live offers">{b.activeOfferCount}</Detail>
                <Detail label="Followers">{b.followerCount}</Detail>
                <Detail label="Strikes (90 days)">{data.strikesInWindow}</Detail>
                <Detail label="Added">{dateTime(b.createdAt)}</Detail>
              </dl>

              <div className="flex gap-2 flex-wrap">
                {can(user, 'promotions.manage') && b.status === 'active' && (
                  <Link className={btn.smallPrimary} href={`/admin/promotions?boost=${b._id}`}>
                    Boost
                  </Link>
                )}
                {can(user, 'business.manage') && b.status === 'unpublished' && (
                  <button className={btn.smallPrimary} onClick={() => open('publish')}>
                    Publish
                  </button>
                )}
                {can(user, 'business.manage') && (
                  <>
                    <button className={btn.small} onClick={() => open('level')}>
                      Set level
                    </button>
                    <button className={btn.small} onClick={() => post('/flags', { isFoodbellClient: !b.isFoodbellClient }, b.isFoodbellClient ? 'Foodbell tag removed' : 'Tagged as Foodbell partner')}>
                      {b.isFoodbellClient ? 'Remove Foodbell tag' : 'Tag as Foodbell partner'}
                    </button>
                    <button className={btn.small} onClick={() => post('/flags', { featured: !b.featured }, b.featured ? 'No longer featured' : 'Featured')}>
                      {b.featured ? 'Unfeature' : 'Feature'}
                    </button>
                    <button className={btn.small} onClick={() => open('merge')}>
                      Merge into…
                    </button>
                    {b.foodbell?.status === 'connected' && (
                      <button className={btn.small} disabled={!!action.busy} onClick={() => post('/foodbell/sync', {}, 'Synced from Foodbell')}>
                        Sync from Foodbell
                      </button>
                    )}
                  </>
                )}
                {can(user, 'business.impersonate') && b.members.some((m) => m.role === 'owner') && (
                  <button className={btn.small} disabled={!!action.busy} onClick={viewAs}>
                    View as business
                  </button>
                )}
                {can(user, 'business.manage') && b.status === 'active' && (
                  <button className={btn.smallDanger} onClick={() => open('unpublish')}>
                    Unpublish
                  </button>
                )}
                {can(user, 'business.suspend') && b.status !== 'suspended' && (
                  <button className={btn.smallDanger} onClick={() => open('suspend')}>
                    Suspend
                  </button>
                )}
                {can(user, 'business.suspend') && b.status === 'suspended' && (
                  <button className={btn.small} onClick={() => post('/unsuspend', {}, 'Unsuspended')}>
                    Unsuspend
                  </button>
                )}
                {can(user, 'business.suspend') && reviewOpen && (
                  <button className={btn.small} onClick={() => open('resolve')}>
                    Close review without suspending
                  </button>
                )}
                {!can(user, 'business.suspend') && can(user, 'business.suspension_suggest') && !reviewOpen && (
                  <button className={btn.smallDanger} onClick={() => open('flag')}>
                    Suggest suspension
                  </button>
                )}
                {can(user, 'business.manage') && b.status !== 'archived' && (
                  <button className={btn.smallDanger} onClick={() => open('archive')}>
                    Archive
                  </button>
                )}
              </div>

              <div>
                <SectionTitle>Claims</SectionTitle>
                {data.claims.length === 0 ? (
                  <p className="text-sm text-muted">No claims.</p>
                ) : (
                  <ul className="flex flex-col gap-1.5 text-sm">
                    {data.claims.map((c) => (
                      <li key={c._id} className="flex items-center gap-2">
                        <Link href={`/admin/claims/${c._id}`} className="flex-1 font-bold hover:text-primary truncate">
                          {c.userId?.name ?? 'Unknown'} · {humanise(c.kind)} · {date(c.submittedAt)}
                        </Link>
                        <StatusPill status={c.status} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {data.reportCases.length > 0 && (
                <div>
                  <SectionTitle>Reports</SectionTitle>
                  <ul className="flex flex-col gap-1.5 text-sm">
                    {data.reportCases.map((r) => (
                      <li key={r._id} className="flex items-center gap-2">
                        <span className="flex-1 font-bold truncate">
                          {r.offerId?.title ?? 'Offer'} · {r.reportCount} report{r.reportCount === 1 ? '' : 's'}
                        </span>
                        <StatusPill status={r.status} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}

          {tab === 'edit' &&
            (can(user, 'business.edit') ? (
              <ProfileForm
                key={b._id}
                initial={{
                  name: b.name,
                  description: b.description,
                  address: b.address,
                  postcode: b.postcode,
                  town: b.town,
                  phone: b.phone,
                  email: b.email,
                  website: b.website,
                  orderUrl: b.orderUrl,
                  logoUrl: b.logoUrl,
                  delivery: b.delivery,
                  collection: b.collection,
                  openingHours: b.openingHours,
                  holidayHours: holidayHoursFrom(b),
                  categories: b.categories.map((c) => c._id),
                }}
                hoursSource={b.openingHoursSource}
                websiteLogo={b.logoSource === 'website' ? b.logoUrl : undefined}
                busy={!!action.busy}
                submitLabel="Save changes"
                onSubmit={(fields) =>
                  action
                    .run(
                      'save',
                      () =>
                        api(`/admin/businesses/${id}`, {
                          method: 'PATCH',
                          body: JSON.stringify(Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined && v !== null))),
                        }),
                      'Saved',
                    )
                    .then(refresh)
                }
              />
            ) : (
              <Alert tone="info">Your role can’t edit businesses.</Alert>
            ))}

          {tab === 'team' && (
            <>
              <ul className="flex flex-col gap-2">
                {b.members.length === 0 && <p className="text-sm text-muted">Nobody manages this listing.</p>}
                {b.members.map((m) => (
                  <li key={m.userId} className="bg-surface rounded-2xl px-4 py-3 flex items-center gap-3 text-sm">
                    <div className="flex-1 min-w-0">
                      <Link href={`/admin/users?open=${m.userId}`} className="font-extrabold hover:text-primary">
                        {m.user?.name ?? 'Unknown'}
                      </Link>
                      <div className="text-[12.5px] text-muted truncate">
                        {m.user?.email} · last login {m.user?.lastLoginAt ? dateTime(m.user.lastLoginAt) : 'never'}
                      </div>
                    </div>
                    <Tag tone={m.role === 'owner' ? 'info' : 'neutral'}>{humanise(m.role)}</Tag>
                  </li>
                ))}
              </ul>
              {can(user, 'business.manage') && (
                <div>
                  <button className={btn.secondary} onClick={() => open('owner')}>
                    Change owner
                  </button>
                </div>
              )}
            </>
          )}

          {tab === 'offers' &&
            (data.offers.length === 0 ? (
              <p className="text-sm text-muted">No offers.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {data.offers.map((o) => (
                  <li key={o._id} className="flex items-center gap-3 text-sm bg-surface rounded-2xl px-4 py-3">
                    <Link href={`/admin/offers?status=all&open=${o._id}`} className="flex-1 min-w-0">
                      <div className="font-extrabold truncate">{o.title}</div>
                      <div className="text-[12.5px] text-muted">
                        {o.displayLabel} · {o.impressions} views · {o.orderClicks} order clicks{o.origin === 'scraper' ? ' · imported' : ''}{o.external?.provider === 'foodbell' ? ' · from Foodbell' : ''}
                      </div>
                    </Link>
                    <StatusPill status={o.status} />
                  </li>
                ))}
              </ul>
            ))}

          {tab === 'billing' && (
            <>
              <dl>
                <Detail label="Plan">
                  {data.subscription ? `${humanise(data.subscription.planKey)}${data.subscription.comp ? ' (complimentary)' : ''}` : 'Free'}
                </Detail>
                {data.subscription && (
                  <>
                    <Detail label="Status">
                      <StatusPill status={data.subscription.status} />
                    </Detail>
                    <Detail label="Price">
                      {money(data.subscription.price)} / {data.subscription.interval === 'annual' ? 'year' : 'month'}
                    </Detail>
                    <Detail label={data.subscription.cancelAtPeriodEnd ? 'Ends' : 'Renews'}>{date(data.subscription.currentPeriodEnd)}</Detail>
                  </>
                )}
              </dl>
              {can(user, 'billing.manage') && (
                <div>
                  <button className={btn.secondary} onClick={() => open('plan')}>
                    Set plan
                  </button>
                </div>
              )}
              <SectionTitle>Payments</SectionTitle>
              {data.payments.length === 0 ? (
                <p className="text-sm text-muted">No payments.</p>
              ) : (
                <ul className="flex flex-col gap-1.5 text-sm">
                  {data.payments.map((p) => (
                    <li key={p._id} className="flex items-center gap-3">
                      <span className="flex-1 truncate font-bold">
                        {p.number ?? '—'} · {p.description}
                      </span>
                      <span className="font-extrabold">{money(p.total)}</span>
                      <StatusPill status={p.status} />
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {tab === 'history' && <AuditTrail entries={data.trail} />}
        </div>
      )}

      <Modal
        open={modal !== null}
        onClose={() => setModal(null)}
        title={
          {
            level: 'Set verification level',
            suspend: `Suspend ${b?.name}`,
            flag: 'Suggest a suspension',
            resolve: 'Close the suspension review',
            owner: 'Change owner',
            merge: 'Merge duplicate listing',
            plan: 'Set plan',
            archive: `Archive ${b?.name}?`,
            hygiene: 'Food hygiene rating',
            radius: 'Where it is shown',
            publish: `Publish ${b?.name}`,
            unpublish: `Unpublish ${b?.name}?`,
          }[modal ?? 'level']
        }
        footer={
          <>
            <button className={btn.secondary} onClick={() => setModal(null)}>
              Cancel
            </button>
            <button className={['suspend', 'archive', 'merge', 'unpublish'].includes(modal ?? '') ? btn.danger : btn.primary} disabled={confirmDisabled} onClick={() => void confirm()}>
              Confirm
            </button>
          </>
        }
      >
        {modalBody()}
      </Modal>
    </Drawer>
  );
}

export function CreateBusinessModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const action = useAction();
  if (!open) return null;
  return (
    <Modal open onClose={onClose} title="Add a business" wide>
      <p className="text-sm text-muted mb-4">The listing goes live at level 0 (unclaimed). Owners can then claim it.</p>
      <Feedback error={action.error} className="mb-4" />
      <ProfileForm
        initial={{ delivery: true, collection: true, categories: [] }}
        busy={!!action.busy}
        submitLabel="Create listing"
        onSubmit={async (fields) => {
          const created = await action.run('create', () =>
            api<{ _id: string }>('/admin/businesses', { method: 'POST', body: JSON.stringify(Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined && v !== ''))) }),
          );
          if (created) onCreated(created._id);
        }}
      />
    </Modal>
  );
}
