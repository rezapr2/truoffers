'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useRef, useState } from 'react';
import { api, ApiError, assetUrl, upload } from '@/lib/api';
import { track } from '@/lib/analytics';
import { useBusiness } from '@/lib/business-context';
import { endTime, ukDateInputValue, ukDateTime, ukDayMonth } from '@/lib/dates';
import { DISPLAY_LABEL_MAX, isLongLabel, offerPrice, priceInput, priceText, shownPrice, timeLeft } from '@/lib/offer-display';
import { saysUpTo, type WordedOffer } from '@/lib/offer-wording';
import type { Offer } from '@/lib/types';
import { Alert, btn, Card, Field, inputClass, Toggle } from '@/components/ui';
import { CheckIcon, GiftIcon, MealBoxIcon, SparklesIcon, UploadIcon } from '@/components/icons';
import SearchPreview from '@/components/SearchPreview';
import VerifiedBadge from '@/components/VerifiedBadge';
import { CHANNEL_FOR_TYPE, ITEM_FIELD, ITEM_MAX, REDEEM_LABELS, WEEKDAY_LABELS, channelsMentioned } from './offer-meta';
import { UpgradeHint } from './shared';

const TYPES = [
  { value: 'percent', label: '% off', hint: 'e.g. 20% off orders over £15', icon: '％' },
  { value: 'fixed', label: '£ off', hint: 'e.g. £5 off your first order', icon: '£' },
  { value: 'bogof', label: '2-for-1', hint: 'Buy one, get one free', icon: '2×' },
  { value: 'free_item', label: 'Freebie', hint: 'e.g. free garlic bread', icon: <GiftIcon className="w-7 h-7" /> },
  { value: 'meal_deal', label: 'Meal deal', hint: 'A bundle at a set price', icon: <MealBoxIcon className="w-7 h-7" /> },
  { value: 'custom', label: 'Other', hint: 'Anything else', icon: '✦' },
] as const;

const REDEEM = [
  { value: 'direct_link', hint: 'Customers tap through to your ordering page' },
  { value: 'code', hint: 'Customers copy a code to use when they order or call' },
  { value: 'phone', hint: 'Customers call and mention TruOffers' },
  { value: 'show_in_store', hint: 'Customers show the offer on their phone in the shop' },
] as const;

const STEPS = ['Offer type', 'Details', 'How to redeem', 'Schedule'] as const;

const CHANNEL_CHOICES = [
  { label: 'Collection & delivery', collection: true, delivery: true },
  { label: 'Collection only', collection: true, delivery: false },
  { label: 'Delivery only', collection: false, delivery: true },
];
const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

interface FormState {
  discountType: string;
  value: string;
  // What the deal is on, or what is free
  item: string;
  maxDiscount: string;
  // "This offer has a price", and the price as typed
  hasPrice: boolean;
  price: string;
  title: string;
  description: string;
  terms: string;
  minOrder: string;
  imageUrl: string;
  displayLabel: string;
  redemptionType: string;
  code: string;
  redemptionUrl: string;
  startsAt: string;
  endsAt: string;
  // Empty = the end of that day
  endsTime: string;
  ongoing: boolean;
  eligibleWeekdays: string[];
  dailyStartTime: string;
  dailyEndTime: string;
  maxRedemptions: string;
  delivery: boolean;
  collection: boolean;
  newCustomersOnly: boolean;
}

function fromOffer(offer?: Offer): FormState {
  const price = offer ? offerPrice(offer) : undefined;
  return {
    discountType: offer?.discountType ?? 'percent',
    value: offer?.value ? String(offer.value) : '',
    item: offer?.item ?? '',
    maxDiscount: priceInput(offer?.maxDiscount || undefined),
    hasPrice: price !== undefined,
    price: priceInput(price),
    title: offer?.title ?? '',
    description: offer?.description ?? '',
    terms: offer?.terms ?? '',
    minOrder: offer?.minOrder ? String(offer.minOrder) : '',
    imageUrl: offer?.imageUrl ?? '',
    displayLabel: offer?.displayLabel ?? '',
    redemptionType: offer?.redemptionType ?? 'direct_link',
    code: offer?.code ?? '',
    redemptionUrl: offer?.redemptionUrl ?? '',
    startsAt: offer?.startsAt && new Date(offer.startsAt).getTime() > Date.now() ? ukDateInputValue(offer.startsAt) : '',
    endsAt: offer?.endsAt ? ukDateInputValue(offer.endsAt) : '',
    endsTime: (offer?.endsAt && endTime(offer.endsAt)) || '',
    ongoing: !offer?.endsAt,
    eligibleWeekdays: offer?.eligibleWeekdays ?? [],
    dailyStartTime: offer?.dailyStartTime ?? '',
    dailyEndTime: offer?.dailyEndTime ?? '',
    maxRedemptions: offer?.maxRedemptions ? String(offer.maxRedemptions) : '',
    delivery: offer?.delivery ?? true,
    collection: offer?.collection ?? true,
    newCustomersOnly: offer?.newCustomersOnly ?? false,
  };
}

/** The offer's value as the API keeps it: a percentage, an amount off, or a meal deal's price. */
function valueOf(f: FormState): number {
  if (f.discountType === 'meal_deal') return priceOf(f) ?? 0;
  return Number(f.value) || 0;
}

/** The price, when the box is ticked and one is entered (a draft can be saved before it is). */
function priceOf(f: FormState): number | undefined {
  return f.hasPrice && Number(f.price) > 0 ? Number(f.price) : undefined;
}

function autoLabel(f: FormState): string {
  const v = valueOf(f);
  switch (f.discountType) {
    case 'percent':
      return v ? `${v}% off` : '% off';
    case 'fixed':
      return v ? `£${v} off` : '£ off';
    case 'bogof':
      return 'Buy 1 Get 1 Free';
    case 'free_item':
      return 'Freebie';
    case 'meal_deal':
      return v ? `Deal £${v}` : 'Meal deal';
    default:
      return 'Special offer';
  }
}

/** When the offer ends: the time given, or the last minute of that day. Null while it's ongoing or no date is picked. */
function endOf(f: FormState): Date | null {
  return f.ongoing || !f.endsAt ? null : ukDateTime(f.endsAt, f.endsTime || '23:59');
}

/** The offer's fields as its title and description are written from (and as the API will store them). */
function wordedOffer(f: FormState, offer?: Offer): WordedOffer {
  return {
    discountType: f.discountType,
    value: valueOf(f),
    valueUnit: f.discountType === offer?.discountType ? offer.valueUnit : undefined,
    upTo: ['percent', 'fixed'].includes(f.discountType) && saysUpTo(f.title),
    maxDiscount: f.discountType === 'percent' ? Number(f.maxDiscount) || null : null,
    item: f.item,
    promotionalPrice: priceOf(f) ?? null,
    minOrder: Number(f.minOrder) || 0,
    collection: f.collection,
    delivery: f.delivery,
    orderTypes: [...(f.collection ? (['collection'] as const) : []), ...(f.delivery ? (['delivery'] as const) : [])],
    eligibleWeekdays: f.eligibleWeekdays,
    dailyStartTime: f.dailyStartTime || undefined,
    dailyEndTime: f.dailyEndTime || undefined,
    endsAt: endOf(f)?.toISOString(),
    newCustomersOnly: f.newCustomersOnly,
  };
}

/** The card as customers will see it (spec: "Live preview card on the right"). */
function Preview({ form, businessName, level, orderUrl }: { form: FormState; businessName: string; level: number; orderUrl?: string }) {
  const [now] = useState(() => new Date());
  const label = form.displayLabel || autoLabel(form);
  // As the card shows it: not again when the badge already says it
  const price = shownPrice({ discountType: form.discountType, value: valueOf(form), promotionalPrice: priceOf(form) ?? null, displayLabel: label });
  const end = endOf(form);
  const ends = !end ? 'Ongoing' : ((!form.startsAt && timeLeft({ endsAt: end.toISOString() }, now)) || `Ends ${ukDayMonth(end)}${form.endsTime ? ` at ${form.endsTime}` : ''}`);
  const how =
    form.redemptionType === 'code'
      ? form.code || 'YOURCODE'
      : form.redemptionType === 'direct_link'
        ? `Order online${form.redemptionUrl || orderUrl ? '' : ' (add your order link)'}`
        : form.redemptionType === 'phone'
          ? 'Call and mention TruOffers'
          : 'Show this screen in store';
  return (
    <div className="max-w-md @3xl:max-w-none @3xl:sticky @3xl:top-20 lg:top-8">
      <div className="text-[12px] font-extrabold uppercase tracking-wide text-muted mb-2">Preview</div>
      <div className="bg-card border border-line rounded-3xl p-3 shadow-sm">
        <div className="relative h-36 rounded-2xl bg-sun-soft flex items-center justify-center px-4 text-center overflow-hidden">
          {form.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={assetUrl(form.imageUrl)} alt="" className="absolute inset-0 w-full h-full object-cover" />
          ) : null}
          <span className={`relative font-display font-extrabold text-balance ${isLongLabel(label) ? 'text-[24px] leading-[1.1]' : 'text-[32px] leading-none'} ${form.imageUrl ? 'bg-card/90 px-3 py-1.5 rounded-xl' : ''} text-brand-deep`}>{label}</span>
        </div>
        <div className="pt-3.5 px-1.5 pb-1">
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="font-display font-extrabold text-[16px]">{businessName}</span>
            <VerifiedBadge level={level} className="text-[11px]" />
          </div>
          <div className="text-[13px] text-ink-soft mt-0.5">{form.title || 'Your offer title'}</div>
          {price !== undefined && <div className="font-display text-[18px] font-extrabold mt-1.5">{priceText(price)}</div>}
          <div className="text-[12px] text-muted mt-2">
            {ends}
            {form.eligibleWeekdays.length ? ` · ${form.eligibleWeekdays.map((d) => WEEKDAY_LABELS[d]).join(', ')}` : ''}
            {Number(form.minOrder) > 0 ? ` · Min order £${form.minOrder}` : ''}
          </div>
          <div className="mt-3 bg-brand-deep text-white rounded-2xl px-4 py-3 text-[13px]">
            <div className="text-[11px] font-bold text-sun uppercase tracking-wide">How to redeem</div>
            <div className="font-extrabold mt-0.5">{how}</div>
            {form.terms && <div className="text-leaf-soft/80 mt-1 line-clamp-2">{form.terms}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Posts an offer, or edits one. `draftFor`: our team writing one for an owner to approve (a done-for-you setup). It is only
 * ever saved as a draft, a new one at `path`, and `onDone` follows instead of My offers.
 */
export default function OfferEditor({ offer, draftFor }: { offer?: Offer; draftFor?: { path: string; onDone: (saved: boolean) => void } }) {
  const router = useRouter();
  const { business, manage, reload } = useBusiness();
  const [form, setForm] = useState<FormState>(() => fromOffer(offer));
  const [step, setStepState] = useState(0);
  // Ticks only for steps already looked at (an existing offer has been through them all)
  const [furthest, setFurthest] = useState(offer ? 3 : 0);
  const topRef = useRef<HTMLDivElement>(null);
  const setStep = (next: number) => {
    setStepState(next);
    setFurthest((f) => Math.max(f, next));
    // "Next" is at the end of the step before, on a phone well down the page: start the new one from its top
    requestAnimationFrame(() => {
      if ((topRef.current?.getBoundingClientRect().top ?? 0) < 0) topRef.current?.scrollIntoView({ block: 'start' });
    });
  };
  const [busy, setBusy] = useState<'save' | 'submit' | 'photo' | 'ai' | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const flags = manage?.plan.flags;
  const verified = (business?.verificationLevel ?? 0) >= 2;
  const editingLive = offer && ['active', 'scheduled', 'pending', 'revision_pending'].includes(offer.status);
  // Customers can see it counting down, so the API won't let it end later
  const [openedAt] = useState(() => new Date());
  const countingDown = !!offer?.publishedAt && !!timeLeft(offer, openedAt);
  const submitLabel = draftFor
    ? 'Save offer'
    : !verified
      ? 'Save — goes live once verified'
      : editingLive
        ? 'Save changes'
        : manage?.plan.autoApprove
          ? 'Publish offer'
          : 'Submit for review';

  const stepErrors = useMemo(() => {
    const errors: Record<number, string | null> = { 0: null, 1: null, 2: null, 3: null };
    if (['percent', 'fixed'].includes(form.discountType) && !(Number(form.value) > 0)) errors[0] = form.discountType === 'percent' ? 'Enter the percentage off' : 'Enter the amount off';
    else if (form.discountType === 'free_item' && !form.item.trim()) errors[0] = 'Say what is free, e.g. garlic bread';
    else if (form.hasPrice && !(Number(form.price) > 0)) errors[0] = 'Enter the price, or untick “This offer has a price”';
    if (form.title.trim().length < 4) errors[1] = 'Give the offer a title (at least 4 characters)';
    else if (!form.collection && !form.delivery) errors[1] = 'Choose whether it’s for collection, delivery or both';
    if (form.redemptionType === 'code' && !form.code.trim()) errors[2] = 'Enter the coupon code';
    if (form.redemptionType === 'direct_link' && !form.redemptionUrl.trim() && !business?.orderUrl) errors[2] = 'Add the link to your ordering page';
    if (!form.ongoing && !form.endsAt) errors[3] = 'Pick an end date, or make it ongoing';
    if (form.startsAt && !form.ongoing && form.endsAt && form.endsAt < form.startsAt) errors[3] = 'The end date must be after the start date';
    else if ((endOf(form)?.getTime() ?? Infinity) <= openedAt.getTime()) errors[3] = 'That end time has already passed';
    if ((form.dailyStartTime && !form.dailyEndTime) || (!form.dailyStartTime && form.dailyEndTime)) errors[3] = 'Set both times of the time window';
    return errors;
  }, [form, business?.orderUrl, openedAt]);

  // The offer's own words against "Available for": "first collection order" shouldn't be offered for delivery too
  const mentioned = channelsMentioned(form.title, form.description, form.terms);
  const channelClash: { message: string; fix: Partial<FormState>; fixLabel: string } | null = (() => {
    const inTitle = !!form.title && channelsMentioned(form.title)[mentioned.collection && !mentioned.delivery ? 'collection' : 'delivery'];
    const where = inTitle ? 'Your title says' : 'Your description or terms say';
    if (mentioned.collection && !mentioned.delivery && form.delivery) {
      return { message: `${where} collection, but this offer is set for ${form.collection ? 'collection & delivery' : 'delivery only'}.`, fix: { collection: true, delivery: false }, fixLabel: 'Make it collection only' };
    }
    if (mentioned.delivery && !mentioned.collection && form.collection && !CHANNEL_FOR_TYPE[form.discountType]) {
      return { message: `${where} delivery, but this offer is set for ${form.delivery ? 'collection & delivery' : 'collection only'}.`, fix: { collection: false, delivery: true }, fixLabel: 'Make it delivery only' };
    }
    return null;
  })();

  if (!business || !manage) return null;

  async function uploadPhoto(file: File) {
    setBusy('photo');
    setError(null);
    try {
      const res = await upload<{ url: string }>('/uploads/image', file);
      set('imageUrl', res.url);
    } catch (err) {
      setError(err as Error);
    } finally {
      setBusy(null);
    }
  }

  async function writeWithAi() {
    setBusy('ai');
    setError(null);
    try {
      const res = await api<{ copy: { title: string; description: string; terms: string; displayLabel: string } }>('/ai/offer-writer', {
        method: 'POST',
        body: JSON.stringify({ businessId: business!._id, discountType: form.discountType, value: valueOf(form) || undefined, minOrder: Number(form.minOrder) || undefined, brief: form.title || undefined }),
      });
      setForm((f) => ({ ...f, ...res.copy }));
    } catch (err) {
      setError(err as Error);
    } finally {
      setBusy(null);
    }
  }

  // `finished`: it has to be complete, and goes live or to a moderator unless it is a draft for the owner to approve
  async function save(finished: boolean) {
    const firstError = Object.entries(stepErrors).find(([, e]) => e);
    if (finished && firstError) {
      setStep(Number(firstError[0]));
      setError(new Error(firstError[1]!));
      return;
    }
    const submit = finished && !draftFor;
    setBusy(finished ? 'submit' : 'save');
    setError(null);
    const body = {
      title: form.title.trim(),
      description: form.description.trim() || undefined,
      discountType: form.discountType,
      value: valueOf(form),
      promotionalPrice: priceOf(form) ?? null,
      item: form.item.trim(),
      maxDiscount: form.discountType === 'percent' ? Number(form.maxDiscount) || null : null,
      displayLabel: form.displayLabel.trim() || undefined,
      minOrder: Number(form.minOrder) || 0,
      redemptionType: form.redemptionType,
      code: form.redemptionType === 'code' ? form.code.trim() || undefined : undefined,
      redemptionUrl: form.redemptionType === 'direct_link' ? form.redemptionUrl.trim() || undefined : undefined,
      terms: form.terms.trim() || undefined,
      imageUrl: form.imageUrl || '',
      // Calendar days: the API starts them at 00:00 and ends them at 23:59 UK time. Null takes off an end set before.
      startsAt: form.startsAt || undefined,
      endsAt: form.ongoing || !form.endsAt ? null : form.endsTime ? endOf(form)!.toISOString() : form.endsAt,
      eligibleWeekdays: form.eligibleWeekdays.length && form.eligibleWeekdays.length < 7 ? form.eligibleWeekdays : [],
      dailyStartTime: form.dailyStartTime || null,
      dailyEndTime: form.dailyEndTime || null,
      maxRedemptions: Number(form.maxRedemptions) || 0,
      delivery: form.delivery,
      collection: form.collection,
      newCustomersOnly: form.newCustomersOnly,
      submit,
    };
    try {
      const res = offer
        ? await api<{ offer: Offer; decision: { status: string } }>(`/offers/${offer._id}`, { method: 'PATCH', body: JSON.stringify(body) })
        : await api<{ offer: Offer; decision: { status: string } }>(draftFor?.path ?? `/businesses/${business!._id}/offers`, { method: 'POST', body: JSON.stringify(body) });
      if (draftFor) return draftFor.onDone(true);
      if (!offer) track('offer_created', { businessId: business!._id });
      await reload();
      const status = res.decision.status;
      const tab = status === 'active' ? 'live' : status;
      // Just posted: My offers suggests a post or video about it
      const posted = submit && (!offer || ['draft', 'rejected'].includes(offer.status)) && ['active', 'scheduled', 'pending'].includes(status);
      router.push(`/dashboard/offers?tab=${tab === 'hidden_by_reports' ? 'hidden' : tab}${posted ? `&posted=${res.offer._id}` : ''}`);
    } catch (err) {
      setError(err as Error);
    } finally {
      setBusy(null);
    }
  }

  const code = error instanceof ApiError ? error.code : undefined;

  return (
    <div ref={topRef} className="grid @3xl:grid-cols-[minmax(0,1fr)_320px] gap-8 items-start scroll-mt-20 lg:scroll-mt-6">
      <div className="@container min-w-0">
        {/* Steps: numbers over their names where the four don't fit side by side */}
        <ol className="grid grid-cols-4 gap-1.5 @xl:flex @xl:gap-2 mb-5 @xl:mb-6">
          {STEPS.map((label, i) => (
            <li key={label}>
              <button
                type="button"
                aria-current={step === i ? 'step' : undefined}
                onClick={() => setStep(i)}
                className={`w-full h-full flex flex-col @xl:flex-row items-center gap-1 @xl:gap-2 text-[12px] leading-tight @xl:text-sm font-bold px-1 @xl:px-3.5 py-2 rounded-2xl @xl:rounded-full cursor-pointer ${
                  step === i ? 'bg-tint-blue text-primary' : stepErrors[i] ? 'bg-card border border-line text-muted' : 'bg-card border border-line'
                }`}
              >
                <span className={`w-6 h-6 flex-none rounded-full flex items-center justify-center text-[12px] ${step === i ? 'bg-primary text-white' : !stepErrors[i] && i <= furthest ? 'bg-verified/15 text-verified' : 'bg-page'}`}>
                  {!stepErrors[i] && step !== i && i <= furthest ? <CheckIcon className="w-3.5 h-3.5" /> : i + 1}
                </span>
                {label}
              </button>
            </li>
          ))}
        </ol>

        {error && (
          <div className="mb-5">
            {code === 'plan_limit' || code === 'plan_feature' ? (
              <UpgradeHint>{error.message}</UpgradeHint>
            ) : (
              <Alert tone="danger">{error.message}</Alert>
            )}
          </div>
        )}

        <Card className="flex flex-col gap-5">
          {step === 0 && (
            <>
              <div className="grid grid-cols-2 @lg:grid-cols-3 gap-2.5 @lg:gap-3">
                {TYPES.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() =>
                      // A delivery- or collection-only deal type sets "Available for" to match
                      setForm((f) => ({ ...f, discountType: t.value, ...(CHANNEL_FOR_TYPE[t.value] ?? {}) }))
                    }
                    className={`text-left rounded-2xl border p-3 @lg:p-4 cursor-pointer transition-colors ${form.discountType === t.value ? 'border-primary bg-tint-blue' : 'border-line hover:border-primary'}`}
                  >
                    <div className="text-2xl mb-1 h-8 flex items-center">{t.icon}</div>
                    <div className="font-extrabold">{t.label}</div>
                    <div className="text-[12.5px] text-muted">{t.hint}</div>
                  </button>
                ))}
              </div>
              {['percent', 'fixed'].includes(form.discountType) && (
                <Field
                  label={form.discountType === 'percent' ? 'Percentage off' : 'Amount off (£)'}
                  hint={form.discountType === 'percent' ? 'Discounts above 70% are checked by a moderator.' : undefined}
                  required
                >
                  <input type="number" inputMode="decimal" min={0} step={form.discountType === 'percent' ? 1 : 0.5} value={form.value} onChange={(e) => set('value', e.target.value)} className={`${inputClass} max-w-[200px]`} />
                </Field>
              )}
              {ITEM_FIELD[form.discountType] && (
                <Field label={ITEM_FIELD[form.discountType].label} hint={ITEM_FIELD[form.discountType].hint} required={form.discountType === 'free_item'}>
                  <input value={form.item} maxLength={ITEM_MAX} onChange={(e) => set('item', e.target.value)} className={inputClass} placeholder={ITEM_FIELD[form.discountType].placeholder} />
                </Field>
              )}
              {form.discountType === 'percent' && (
                <Field label="Maximum discount (£)" hint="The most it takes off an order. Leave empty for no limit.">
                  <input type="number" inputMode="decimal" min={0} max={500} step={0.5} value={form.maxDiscount} onChange={(e) => set('maxDiscount', e.target.value)} className={`${inputClass} max-w-[200px]`} />
                </Field>
              )}
              <label className="flex items-center gap-2.5 text-sm font-extrabold cursor-pointer">
                <input type="checkbox" className="w-4 h-4 accent-primary" checked={form.hasPrice} onChange={(e) => set('hasPrice', e.target.checked)} />
                This offer has a price
              </label>
              {form.hasPrice && (
                <Field label="Price (£)" required hint={form.discountType === 'meal_deal' ? 'What the meal deal costs, e.g. 12.99' : 'What the deal costs, e.g. 12.99'}>
                  <input type="number" inputMode="decimal" min={0.01} max={1000} step={0.01} value={form.price} onChange={(e) => set('price', e.target.value)} className={`${inputClass} max-w-[200px]`} placeholder="12.99" />
                </Field>
              )}
            </>
          )}

          {step === 1 && (
            <>
              <Field label="Title" required hint="What customers get, in a few words: “20% off orders over £15”.">
                <div className="flex flex-col @md:flex-row gap-2">
                  <input value={form.title} maxLength={120} onChange={(e) => set('title', e.target.value)} className={inputClass} placeholder="e.g. 20% off orders over £15" />
                  {flags?.aiOfferWriter && (
                    <button type="button" onClick={writeWithAi} disabled={busy === 'ai'} className={`${btn.secondary} whitespace-nowrap`}>
                      {busy === 'ai' ? (
                        'Writing…'
                      ) : (
                        <>
                          <SparklesIcon className="w-4 h-4" /> Write it
                        </>
                      )}
                    </button>
                  )}
                </div>
              </Field>
              <Field label="Description" hint="A sentence or two selling the offer.">
                <textarea rows={3} maxLength={600} value={form.description} onChange={(e) => set('description', e.target.value)} className={`${inputClass} resize-none`} />
              </Field>
              <Field label="Terms" hint="e.g. Not valid with other offers. One per order.">
                <textarea rows={2} maxLength={600} value={form.terms} onChange={(e) => set('terms', e.target.value)} className={`${inputClass} resize-none`} />
              </Field>
              <div className="grid @lg:grid-cols-2 gap-4">
                <Field label="Minimum order (£)" hint="Leave empty for none.">
                  <input type="number" inputMode="decimal" min={0} step={0.5} value={form.minOrder} onChange={(e) => set('minOrder', e.target.value)} className={inputClass} />
                </Field>
                <Field label="Badge text" hint={`Shown big on the card, up to ${DISPLAY_LABEL_MAX} characters. Default: “${autoLabel(form)}”`}>
                  <input value={form.displayLabel} maxLength={DISPLAY_LABEL_MAX} onChange={(e) => set('displayLabel', e.target.value)} className={inputClass} placeholder={autoLabel(form)} />
                </Field>
              </div>
              <Field label="Photo" hint="JPG, PNG or WebP, up to 5 MB.">
                <div className="flex items-center gap-3 flex-wrap">
                  <label className={`${btn.secondary} cursor-pointer`}>
                    <UploadIcon className="w-4 h-4" /> {busy === 'photo' ? 'Uploading…' : form.imageUrl ? 'Replace photo' : 'Upload photo'}
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => e.target.files?.[0] && uploadPhoto(e.target.files[0])} />
                  </label>
                  {form.imageUrl && (
                    <button type="button" className={btn.link} onClick={() => set('imageUrl', '')}>
                      Remove
                    </button>
                  )}
                </div>
              </Field>
              <Field label="Available for" required hint="Shown on the offer as “Available for”. Keep it the same as your title and terms.">
                <div className="flex gap-2 flex-wrap" role="radiogroup" aria-label="Available for">
                  {CHANNEL_CHOICES.map((c) => {
                    const on = form.collection === c.collection && form.delivery === c.delivery;
                    const locked = !!CHANNEL_FOR_TYPE[form.discountType] && !on;
                    return (
                      <button
                        key={c.label}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        disabled={locked}
                        onClick={() => setForm((f) => ({ ...f, collection: c.collection, delivery: c.delivery }))}
                        className={`text-sm font-bold px-4 py-2.5 rounded-full border cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                          on ? 'border-primary bg-tint-blue text-primary' : 'border-line hover:border-primary'
                        }`}
                      >
                        {c.label}
                      </button>
                    );
                  })}
                </div>
              </Field>
              {channelClash && (
                <Alert
                  tone="warning"
                  action={
                    <button type="button" className={btn.small} onClick={() => setForm((f) => ({ ...f, ...channelClash.fix }))}>
                      {channelClash.fixLabel}
                    </button>
                  }
                >
                  {channelClash.message}
                </Alert>
              )}
              <Toggle checked={form.newCustomersOnly} onChange={(v) => set('newCustomersOnly', v)} label="New customers only" />
            </>
          )}

          {step === 2 && (
            <>
              <div className="grid @lg:grid-cols-2 gap-2.5 @lg:gap-3">
                {REDEEM.map((r) => {
                  const locked = r.value === 'code' && !flags?.couponCodes && offer?.redemptionType !== 'code';
                  return (
                    <button
                      key={r.value}
                      type="button"
                      disabled={locked}
                      onClick={() => set('redemptionType', r.value)}
                      className={`text-left rounded-2xl border p-4 cursor-pointer transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${form.redemptionType === r.value ? 'border-primary bg-tint-blue' : 'border-line hover:border-primary'}`}
                    >
                      <div className="font-extrabold">{REDEEM_LABELS[r.value]}</div>
                      <div className="text-[12.5px] text-muted">{locked ? `Coupon codes are on Standard and above (you’re on ${manage.plan.name}).` : r.hint}</div>
                    </button>
                  );
                })}
              </div>
              {form.redemptionType === 'code' && (
                <Field label="Coupon code" required>
                  <input value={form.code} maxLength={30} onChange={(e) => set('code', e.target.value.toUpperCase().replace(/\s+/g, ''))} className={`${inputClass} max-w-xs font-display tracking-wider`} placeholder="TRU20" />
                </Field>
              )}
              {form.redemptionType === 'direct_link' && (
                <Field
                  label="Link to your ordering page"
                  hint={business.orderUrl ? `Leave empty to use your order link (${business.orderUrl}). It must be your own website or a known ordering provider, or a moderator checks it.` : 'It must be your own website or a known ordering provider (e.g. Foodbell), or a moderator checks it.'}
                >
                  <input type="url" inputMode="url" autoCapitalize="none" value={form.redemptionUrl} onChange={(e) => set('redemptionUrl', e.target.value)} className={inputClass} placeholder="https://" />
                </Field>
              )}
              {form.redemptionType === 'phone' && !business.phone && <Alert tone="warning">Add your phone number to your profile so customers can call.</Alert>}
            </>
          )}

          {step === 3 && (
            <>
              <div className="grid @lg:grid-cols-2 gap-4">
                <Field label="Starts" hint={flags?.scheduledOffers ? 'Leave empty to start as soon as it’s approved.' : `Scheduling for later is on Standard and above.`}>
                  <input type="date" value={form.startsAt} min={ukDateInputValue(new Date())} disabled={!flags?.scheduledOffers} onChange={(e) => set('startsAt', e.target.value)} className={inputClass} />
                </Field>
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-extrabold">Ends</span>
                  <div className="flex flex-col gap-2">
                    <input type="date" aria-label="End date" value={form.endsAt} disabled={form.ongoing} min={form.startsAt || ukDateInputValue(openedAt)} onChange={(e) => set('endsAt', e.target.value)} className={inputClass} />
                    <label className="flex items-center gap-3 text-sm font-bold">
                      <span className="flex-none">at</span>
                      <input type="time" aria-label="End time (optional)" value={form.endsTime} disabled={form.ongoing || !form.endsAt} onChange={(e) => set('endsTime', e.target.value)} className={`${inputClass} min-w-0`} />
                    </label>
                  </div>
                  <span className="text-[12.5px] text-muted leading-snug">Leave the time empty to run until midnight. Customers see a countdown for the last 24 hours.</span>
                  <Toggle checked={form.ongoing} disabled={countingDown} onChange={(v) => set('ongoing', v)} label="Ongoing (no end date)" />
                </div>
              </div>
              {countingDown && (
                <Alert tone="info" title="This offer is counting down">
                  Customers can see when it ends, so you can end it sooner but not later. Let it finish, then post a new one.
                </Alert>
              )}
              <Field label="Days of the week" hint="Leave all off for every day.">
                <div className="grid grid-cols-7 gap-1 @md:flex @md:gap-2 @md:flex-wrap">
                  {WEEKDAYS.map((d) => {
                    const on = form.eligibleWeekdays.includes(d);
                    return (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={on}
                        onClick={() => set('eligibleWeekdays', on ? form.eligibleWeekdays.filter((x) => x !== d) : [...form.eligibleWeekdays, d])}
                        className={`@md:w-14 py-2 rounded-xl text-[13px] @md:text-sm font-bold border cursor-pointer ${on ? 'bg-primary text-white border-primary' : 'border-line hover:border-primary'}`}
                      >
                        {WEEKDAY_LABELS[d]}
                      </button>
                    );
                  })}
                </div>
              </Field>
              <div className="grid grid-cols-2 @lg:grid-cols-3 gap-4">
                <Field label="From (time)">
                  <input type="time" value={form.dailyStartTime} onChange={(e) => set('dailyStartTime', e.target.value)} className={inputClass} />
                </Field>
                <Field label="Until (time)">
                  <input type="time" value={form.dailyEndTime} onChange={(e) => set('dailyEndTime', e.target.value)} className={inputClass} />
                </Field>
                <Field label="Usage cap" hint="Total redemptions; empty = no cap." className="col-span-2 @lg:col-span-1">
                  <input type="number" inputMode="numeric" min={0} value={form.maxRedemptions} onChange={(e) => set('maxRedemptions', e.target.value)} className={inputClass} />
                </Field>
              </div>
            </>
          )}

          <SearchPreview offer={wordedOffer(form, offer)} business={business} note="Written for you from what you enter here." />

          {stepErrors[step] && <div className="text-[13px] font-bold text-muted">{stepErrors[step]}</div>}

          <div className="flex items-center gap-3 flex-wrap pt-2 border-t border-line">
            {step > 0 && (
              <button type="button" className={`${btn.secondary} @max-md:flex-1`} onClick={() => setStep(step - 1)}>
                ← Back
              </button>
            )}
            {step < STEPS.length - 1 ? (
              <button type="button" className={`${btn.primary} @max-md:flex-1`} onClick={() => setStep(step + 1)}>
                Next →
              </button>
            ) : (
              <button type="button" className={`${btn.primary} @max-md:flex-1`} disabled={!!busy} onClick={() => save(true)}>
                {busy === 'submit' ? 'Saving…' : submitLabel}
              </button>
            )}
            {!draftFor && (!offer || ['draft', 'rejected'].includes(offer.status)) && (
              <button type="button" className={btn.secondary} disabled={!!busy || form.title.trim().length < 4} onClick={() => save(false)}>
                {busy === 'save' ? 'Saving…' : 'Save draft'}
              </button>
            )}
            {draftFor ? (
              <button type="button" className="text-sm font-bold text-muted ml-auto py-3 -my-3 cursor-pointer" onClick={() => draftFor.onDone(false)}>
                Cancel
              </button>
            ) : (
              <Link href="/dashboard/offers" className="text-sm font-bold text-muted ml-auto py-3 -my-3">
                Cancel
              </Link>
            )}
          </div>
          {!draftFor && !verified && <p className="text-[12.5px] text-muted">Your business isn’t verified yet, so offers are saved as drafts and submitted automatically once a moderator verifies you.</p>}
          {draftFor && <p className="text-[12.5px] text-muted">It stays a draft until the owner approves it.</p>}
          {!draftFor && verified && !manage.plan.autoApprove && <p className="text-[12.5px] text-muted">On the {manage.plan.name} plan every offer is checked by our team before it goes live.</p>}
        </Card>
      </div>
      <Preview form={form} businessName={business.name} level={business.verificationLevel} orderUrl={business.orderUrl} />
    </div>
  );
}
