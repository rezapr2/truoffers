'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ChevronDownIcon, PlusIcon } from '@/components/icons';
import { Alert, btn, Card, EmptyState, Feedback, Field, inputClass, Modal, SectionTitle, Spinner, StatusPill, Tag, Toggle } from '@/components/ui';
import { api } from '@/lib/api';
import { ukDate, ukDateInputValue, ukDateTime, ukTimeInputValue } from '@/lib/dates';
import { dateTime, humanise } from '@/lib/format';
import { useAction, useApi, useDebounced } from '@/lib/hooks';
import { lastUsable } from '@/lib/offer-display';
import type { Boost, BoostPlace, Category, Offer, PromotionBooking } from '@/lib/types';
import { Table, Td, Th } from '../_components/admin-ui';

type Takeaway = NonNullable<Boost['businessId']>;

const PLACES: { key: BoostPlace; name: string; where: string }[] = [
  { key: 'homepage', name: 'Homepage', where: '“Featured offers”, right under the search' },
  { key: 'offers', name: 'Offers page', where: 'First in the results, whatever the sort' },
  { key: 'cuisine', name: 'Cuisine', where: 'First when customers pick its cuisine' },
  { key: 'flash', name: 'Flash deals', where: 'Above the results on the offers page, with a countdown' },
  { key: 'takeaways', name: 'Takeaways page', where: 'First in the directory: the takeaway, not an offer' },
];
const placeName = (key: BoostPlace) => PLACES.find((p) => p.key === key)!.name;

// The paid promotion sold for each place
const PRODUCT_PLACE: Record<PromotionBooking['productKey'], BoostPlace> = { homepage_spot: 'homepage', top_of_search: 'offers', category_feature: 'cuisine', flash_deal: 'flash' };

// The API's rule: an offer can only be a boosted flash deal this close to its end
const FLASH_DAYS = 7;
const DAY = 86_400_000;

const longDay = (at: string | Date) => ukDate(at, { weekday: 'long', day: 'numeric', month: 'long' });

/** The page a boost shows on, as a customer near the takeaway sees it. */
function pageFor(place: BoostPlace, business: Takeaway, cuisine?: { slug: string }): string {
  const near = encodeURIComponent(business.postcode);
  if (place === 'homepage') return '/';
  if (place === 'takeaways') return `/takeaways?q=${near}`;
  return `/offers?postcode=${near}${place === 'cuisine' && cuisine ? `&category=${cuisine.slug}` : ''}${place === 'flash' ? '#flash-deals' : ''}`;
}

/** Who sees it in a place, when that was narrowed or widened. */
function limits(boost: Boost, place: BoostPlace): string {
  if (place === 'homepage') return boost.everyone ? 'Everyone in the UK' : '';
  if (place === 'offers') return boost.areas.join(', ');
  if (place === 'cuisine') return boost.categoryIds.map((c) => c.name).join(', ');
  return '';
}

function paidWhere(b: PromotionBooking): string {
  return [b.scope.area, typeof b.scope.categoryId === 'object' ? b.scope.categoryId.name : undefined, b.scope.city && humanise(b.scope.city)].filter(Boolean).join(', ');
}

interface Current {
  boosts: Boost[];
  paid: PromotionBooking[];
  lineup: Record<BoostPlace, string[]>;
}

// ---- What shows in each place now ----------------------------------------------------------------------

function Lineup({ data, manage, busy, onOrder }: { data: Current; manage: boolean; busy: boolean; onOrder: (place: BoostPlace, ids: string[]) => void }) {
  const byId = new Map(data.boosts.map((b) => [b._id, b]));
  return (
    <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
      {PLACES.map(({ key, name, where }) => {
        const paid = data.paid.filter((p) => PRODUCT_PLACE[p.productKey] === key);
        const ids = data.lineup[key];
        const move = (i: number, by: -1 | 1) => {
          const next = [...ids];
          [next[i], next[i + by]] = [next[i + by], next[i]];
          onOrder(key, next);
        };
        return (
          <Card key={key} padded={false} className="p-5">
            <div className="font-display text-base font-extrabold">{name}</div>
            <div className="text-[12.5px] text-muted mb-3">{where}</div>
            {paid.length + ids.length === 0 ? (
              <p className="text-sm text-muted">Nothing promoted here.</p>
            ) : (
              <ol className="flex flex-col divide-y divide-line">
                {paid.map((p) => (
                  <li key={p._id} className="py-2 flex items-start gap-3 text-sm">
                    <div className="flex-1 min-w-0">
                      <div className="font-bold truncate">{typeof p.businessId === 'object' ? p.businessId.name : ''}</div>
                      <div className="text-[12.5px] text-muted truncate">{[typeof p.offerId === 'object' ? p.offerId.title : '', paidWhere(p)].filter(Boolean).join(' · ')}</div>
                    </div>
                    <Tag>{p.source === 'purchase' ? 'Paid' : p.source === 'plan_credit' ? 'Plan credit' : 'Granted'}</Tag>
                  </li>
                ))}
                {ids.map((id, i) => {
                  const b = byId.get(id);
                  if (!b?.businessId) return null;
                  const detail = [key === 'takeaways' ? '' : b.offerId?.title, limits(b, key)].filter(Boolean).join(' · ');
                  return (
                    <li key={id} className="py-2 flex items-start gap-2 text-sm">
                      <div className="flex-1 min-w-0">
                        <div className="font-bold truncate">{b.businessId.name}</div>
                        {detail && <div className="text-[12.5px] text-muted truncate">{detail}</div>}
                        {b.hidden[key] ? (
                          <div className="text-[12.5px] font-bold text-danger">Not showing: {b.hidden[key]}</div>
                        ) : (
                          <Link href={pageFor(key, b.businessId, b.categoryIds[0])} target="_blank" className="text-[12.5px] font-bold text-primary">
                            See it ↗
                          </Link>
                        )}
                      </div>
                      {manage && ids.length > 1 && (
                        <div className="flex gap-1 flex-none">
                          {([-1, 1] as const).map((by) => (
                            <button
                              key={by}
                              type="button"
                              aria-label={`Move ${b.businessId!.name} ${by < 0 ? 'up' : 'down'} on ${name}`}
                              disabled={busy || !ids[i + by]}
                              onClick={() => move(i, by)}
                              className="w-8 h-8 rounded-lg border border-line flex items-center justify-center cursor-pointer hover:border-primary hover:text-primary disabled:opacity-30 disabled:cursor-default"
                            >
                              <ChevronDownIcon className={`w-4 h-4 ${by < 0 ? 'rotate-180' : ''}`} />
                            </button>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </Card>
        );
      })}
    </div>
  );
}

// ---- The form ------------------------------------------------------------------------------------------

/** What the form opens with: nothing, a takeaway (from its admin page), a boost to change, or an old one to run again. */
export interface BoostDraft {
  business?: Takeaway;
  offerId?: string;
  from?: Boost;
  /** Change this one rather than start another */
  change?: boolean;
}

const LENGTHS = [
  { days: 3, label: '3 days' },
  { days: 7, label: '1 week' },
  { days: 14, label: '2 weeks' },
  { days: 28, label: '4 weeks' },
];

const chip = (on: boolean) =>
  `text-[13px] font-bold px-3.5 py-2 rounded-full border cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-default ${on ? 'border-primary bg-tint-blue text-primary' : 'border-line bg-card hover:border-primary'}`;

export function TakeawayPicker({ onPick }: { onPick: (b: Takeaway) => void }) {
  const [query, setQuery] = useState('');
  const [foodbell, setFoodbell] = useState(false);
  const q = useDebounced(query.trim());
  const search = q.length >= 2 || foodbell;
  const { data, error } = useApi<{ items: Takeaway[]; total: number }>(search ? `/admin/businesses?status=active&q=${encodeURIComponent(q.length >= 2 ? q : '')}${foodbell ? '&flag=foodbell' : ''}` : null);
  const shown = search ? (data?.items.slice(0, 8) ?? []) : [];
  return (
    <div className="flex flex-col gap-2">
      <Field label="Takeaway">
        <input className={inputClass} placeholder="Search by name, postcode or phone" value={query} onChange={(e) => setQuery(e.target.value)} />
      </Field>
      <button type="button" aria-pressed={foodbell} className={`${chip(foodbell)} self-start`} onClick={() => setFoodbell(!foodbell)}>
        Foodbell clients only
      </button>
      <Feedback error={error} />
      {search && data && shown.length === 0 && <p className="text-sm text-muted px-3 py-2">No live takeaway matches.</p>}
      <div className="flex flex-col">
        {shown.map((b) => (
          <button key={b._id} type="button" className="text-left text-sm font-bold rounded-xl px-3 py-2 hover:bg-tint-blue cursor-pointer flex items-center gap-2" onClick={() => onPick(b)}>
            <span className="truncate">{b.name}</span>
            <span className="text-muted flex-none">· {b.town ?? b.postcode}</span>
            {b.isFoodbellClient && <Tag tone="info">Foodbell</Tag>}
          </button>
        ))}
      </div>
      {search && data && data.total > shown.length && <p className="text-[12.5px] text-muted px-3">{data.total - shown.length} more. Type a name or postcode to narrow it down.</p>}
    </div>
  );
}

export function BoostModal({ draft, onClose, onDone }: { draft: BoostDraft; onClose: () => void; onDone: (notice: string) => void }) {
  const from = draft.from;
  const changing = !!draft.change && !!from;
  const running = changing && from.status === 'live';
  const action = useAction();
  const [business, setBusiness] = useState<Takeaway | null>(draft.business ?? from?.businessId ?? null);
  const [form, setForm] = useState({
    offerId: draft.offerId ?? from?.offerId?._id ?? '',
    places: from?.places ?? ([] as BoostPlace[]),
    everyone: from?.everyone ?? false,
    someAreas: !!from?.areas.length,
    areas: from?.areas.join(', ') ?? '',
    categoryIds: from?.categoryIds.map((c) => c._id) ?? ([] as string[]),
    startDay: changing ? ukDateInputValue(from.startsAt) : ukDateInputValue(new Date()),
    // Days to run, or 0 for a chosen last day
    days: changing ? 0 : 7,
    lastDay: changing ? ukDateInputValue(from.endsAt) : '',
    tellOwner: from?.tellOwner ?? true,
    note: from?.note ?? '',
  });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const offers = useApi<{ items: Offer[] }>(business ? `/admin/offers?status=active,scheduled,revision_pending&businessId=${business._id}` : null);
  const categories = useApi<Category[]>('/categories');
  const [now] = useState(() => new Date());

  // Live ones first
  const choices = [...(offers.data?.items ?? [])].sort((a, b) => Number(a.status === 'scheduled') - Number(b.status === 'scheduled'));
  const own = (categories.data ?? []).filter((c) => business?.categories.map(String).includes(c._id));
  const offer = choices.find((o) => o._id === form.offerId);
  const today = ukDateInputValue(now);
  const startsAt = running ? new Date(from.startsAt) : form.startDay && form.startDay > today ? ukDateTime(form.startDay, '00:00') : now;
  const endsAt = form.days
    ? new Date(startsAt.getTime() + form.days * DAY)
    : !form.lastDay
      ? null
      : // Left alone, it keeps its exact end
        changing && form.lastDay === ukDateInputValue(from.endsAt)
        ? new Date(from.endsAt)
        : new Date(ukDateTime(form.lastDay, '23:59').getTime() + 59_000);

  const offerEnds = offer ? lastUsable(offer) : null;
  const offerStarts = offer?.status === 'scheduled' && offer.startsAt && new Date(offer.startsAt) > startsAt ? new Date(offer.startsAt) : null;
  const offerNote = offerStarts
    ? `This offer starts on ${longDay(offerStarts)}. Until then only the Takeaways page shows the boost.`
    : offerEnds && endsAt && offerEnds < endsAt
      ? `This offer ends on ${longDay(offerEnds)}, before the boost does. After that only the Takeaways page still shows it.`
      : undefined;
  const flashFrom = offerEnds && new Date(offerEnds.getTime() - FLASH_DAYS * DAY);
  /** Why a place can't be ticked for this takeaway and offer. */
  const unavailable = (place: BoostPlace): string | null => {
    if (place === 'takeaways' || !business || !offers.data) return null;
    if (!offers.data.items.length) return 'It needs a live offer';
    if (place === 'cuisine' && categories.data && !own.length) return 'It has no cuisine set. Add one to its listing first.';
    if (place === 'flash' && offer) {
      if (!flashFrom) return 'Flash deals are about to end, and this offer has no end date';
      if (endsAt && flashFrom >= endsAt) return `Only in an offer’s last ${FLASH_DAYS} days: this one could join on ${longDay(flashFrom)}`;
    }
    return null;
  };
  const open = PLACES.filter((p) => !unavailable(p.key)).map((p) => p.key);
  const places = form.places.filter((p) => open.includes(p));
  const all = open.length > 0 && open.every((p) => places.includes(p));
  const needsOffer = places.some((p) => p !== 'takeaways');
  const ready = !!business && places.length > 0 && (!needsOffer || !!offer) && !!endsAt && endsAt > now && endsAt > startsAt && (!form.someAreas || !places.includes('offers') || !!form.areas.trim());

  const save = async () => {
    if (!ready || !business) return;
    const body = {
      ...(changing ? {} : { businessId: business._id }),
      ...(needsOffer ? { offerId: form.offerId } : {}),
      places,
      everyone: form.everyone,
      areas: form.someAreas ? form.areas.split(/[,;\n]+/).map((a) => a.trim()).filter(Boolean) : [],
      // Every cuisine is the same as not choosing
      categoryIds: form.categoryIds.length < own.length ? form.categoryIds : [],
      ...(startsAt > now || running ? { startsAt: startsAt.toISOString() } : {}),
      endsAt: endsAt!.toISOString(),
      note: form.note.trim() || undefined,
      tellOwner: form.tellOwner,
    };
    const saved = await action.run('save', () => api<{ startsAt: string }>(changing ? `/admin/boosts/${from._id}` : '/admin/boosts', { method: changing ? 'PUT' : 'POST', body: JSON.stringify(body) }));
    if (saved) onDone(changing ? `${business.name}: changes saved` : startsAt > now ? `${business.name} will be boosted from ${longDay(startsAt)}` : `${business.name} is boosted until ${longDay(endsAt!)}`);
  };

  const options: Partial<Record<BoostPlace, React.ReactNode>> = {
    homepage: (
      <div className="flex gap-2 flex-wrap">
        <button type="button" aria-pressed={!form.everyone} className={chip(!form.everyone)} onClick={() => set({ everyone: false })}>
          People it can reach
        </button>
        <button type="button" aria-pressed={form.everyone} className={chip(form.everyone)} onClick={() => set({ everyone: true })}>
          Everyone in the UK
        </button>
        <p className="w-full text-[12.5px] text-muted">
          {form.everyone ? 'Also people too far away to order from it.' : 'And visitors who haven’t told us where they are.'}
        </p>
      </div>
    ),
    offers: (
      <div className="flex gap-2 flex-wrap items-center">
        <button type="button" aria-pressed={!form.someAreas} className={chip(!form.someAreas)} onClick={() => set({ someAreas: false })}>
          Every search it comes up in
        </button>
        <button type="button" aria-pressed={form.someAreas} className={chip(form.someAreas)} onClick={() => set({ someAreas: true, areas: form.areas || (business?.postcodeArea ?? '') })}>
          Only some postcode areas
        </button>
        {form.someAreas && (
          <input aria-label="Postcode areas" placeholder="LS6, LS1, LS2" className={inputClass} value={form.areas} onChange={(e) => set({ areas: e.target.value.toUpperCase() })} />
        )}
      </div>
    ),
    cuisine: own.length > 1 && (
      <div className="flex gap-2 flex-wrap">
        {own.map((c) => {
          const every = !form.categoryIds.length;
          const on = every || form.categoryIds.includes(c._id);
          const next = every ? own.filter((o) => o._id !== c._id).map((o) => o._id) : on ? form.categoryIds.filter((id) => id !== c._id) : [...form.categoryIds, c._id];
          return (
            <button key={c._id} type="button" aria-pressed={on} className={chip(on)} disabled={on && form.categoryIds.length === 1} onClick={() => set({ categoryIds: next })}>
              {c.name}
            </button>
          );
        })}
      </div>
    ),
  };

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={changing ? `Change ${from.businessId?.name ?? 'this'} boost` : 'Boost a takeaway'}
      footer={
        <>
          <button className={btn.secondary} onClick={onClose}>
            Cancel
          </button>
          <button className={btn.primary} disabled={!ready || !!action.busy} onClick={save}>
            {action.busy ? 'Saving…' : changing ? 'Save changes' : startsAt > now ? 'Schedule boost' : 'Start boost'}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        {!business ? (
          <TakeawayPicker
            onPick={(b) => {
              setBusiness(b);
              set({ offerId: '', categoryIds: [] });
            }}
          />
        ) : (
          <>
            <div className="flex items-center gap-3 bg-surface rounded-2xl px-4 py-3">
              <span className="flex-1 min-w-0">
                <span className="font-extrabold">{business.name}</span> <span className="text-sm text-muted">{business.town ?? business.postcode}</span>{' '}
                {business.isFoodbellClient && <Tag tone="info">Foodbell</Tag>}
              </span>
              {!changing && (
                <button type="button" className={btn.link} onClick={() => setBusiness(null)}>
                  Change
                </button>
              )}
            </div>

            <Feedback error={offers.error} />
            {offers.data && offers.data.items.length === 0 ? (
              <Alert tone="info">It has no live offer, so only the Takeaways page can show it. Post an offer for it to use the other places.</Alert>
            ) : (
              <Field label="Offer" hint={offerNote}>
                <select className={inputClass} value={form.offerId} onChange={(e) => set({ offerId: e.target.value })}>
                  <option value="">Choose an offer</option>
                  {choices.map((o) => (
                    <option key={o._id} value={o._id}>
                      {o.displayLabel}: {o.title}
                      {o.status === 'scheduled' ? ' (scheduled)' : ''}
                    </option>
                  ))}
                </select>
              </Field>
            )}

            <fieldset>
              <div className="flex items-center justify-between gap-3 mb-2">
                <legend className="text-sm font-extrabold">Where it shows</legend>
                <button type="button" className={`${btn.link} text-sm`} disabled={!open.length} onClick={() => set({ places: all ? [] : open })}>
                  {all ? 'Clear' : open.length === PLACES.length ? 'Everywhere' : `All ${open.length} available`}
                </button>
              </div>
              <div className="border border-line rounded-2xl divide-y divide-line">
                {PLACES.map(({ key, name, where }) => {
                  const why = unavailable(key);
                  const on = places.includes(key);
                  return (
                    <div key={key} className="px-4 py-3">
                      <label className={`flex items-start gap-3 ${why ? 'opacity-60' : 'cursor-pointer'}`}>
                        <input
                          type="checkbox"
                          className="mt-1 w-4 h-4 flex-none accent-[var(--color-primary)]"
                          checked={on}
                          disabled={!!why}
                          onChange={() => set({ places: on ? places.filter((p) => p !== key) : [...places, key] })}
                        />
                        <span>
                          <span className="text-sm font-bold block">{name}</span>
                          <span className="text-[12.5px] text-muted block">{why ?? where}</span>
                        </span>
                      </label>
                      {on && options[key] && <div className="mt-3 pl-7">{options[key]}</div>}
                    </div>
                  );
                })}
              </div>
            </fieldset>

            <div className="flex flex-col gap-3">
              <div className="text-sm font-extrabold">When</div>
              {!running && (
                <Field label="Starts" className="max-w-[14rem]" hint={form.startDay <= today ? 'As soon as you save' : 'At midnight'}>
                  <input type="date" className={inputClass} min={today} value={form.startDay} onChange={(e) => set({ startDay: e.target.value || today })} />
                </Field>
              )}
              <div className="flex gap-2 flex-wrap items-center">
                {!running &&
                  LENGTHS.map((l) => (
                    <button key={l.days} type="button" aria-pressed={form.days === l.days} className={chip(form.days === l.days)} onClick={() => set({ days: l.days })}>
                      {l.label}
                    </button>
                  ))}
                {!running && (
                  <button type="button" aria-pressed={!form.days} className={chip(!form.days)} onClick={() => set({ days: 0, lastDay: form.lastDay || (endsAt ? ukDateInputValue(endsAt) : '') })}>
                    Until a date
                  </button>
                )}
                {!form.days && (
                  <input type="date" aria-label="Last day" className={`${inputClass} max-w-[14rem]`} min={form.startDay > today ? form.startDay : today} value={form.lastDay} onChange={(e) => set({ lastDay: e.target.value })} />
                )}
              </div>
              {endsAt && (
                <p className="text-sm text-ink-soft">
                  Ends on {longDay(endsAt)} at {ukTimeInputValue(endsAt)}.
                </p>
              )}
            </div>

            <Toggle checked={form.tellOwner} disabled={running} onChange={(v) => set({ tellOwner: v })} label="Tell the owner" hint="One email and dashboard message when it starts, and one when it ends. It says where and until when." />
            <Field label="Note for the team" hint="The owner never sees it.">
              <input className={inputClass} maxLength={300} placeholder="New client kick-start" value={form.note} onChange={(e) => set({ note: e.target.value })} />
            </Field>
          </>
        )}
        <Feedback error={action.error} />
      </div>
    </Modal>
  );
}

// ---- The tab -------------------------------------------------------------------------------------------

function Rows({ boosts, manage, busy, onChange, onStop, onAgain }: { boosts: Boost[]; manage: boolean; busy: boolean; onChange?: (b: Boost) => void; onStop?: (b: Boost) => void; onAgain?: (b: Boost) => void }) {
  return (
    <Table minWidth={860}>
      <thead className="bg-surface">
        <tr>
          <Th>Takeaway & offer</Th>
          <Th>Where</Th>
          <Th>When</Th>
          <Th>Status</Th>
          <Th />
        </tr>
      </thead>
      <tbody>
        {boosts.map((b) => {
          const hidden = Object.entries(b.hidden) as [BoostPlace, string][];
          return (
            <tr key={b._id} className="border-t border-line align-top">
              <Td>
                {b.businessId ? (
                  <Link href={`/admin/businesses?open=${b.businessId._id}`} className="font-bold hover:text-primary">
                    {b.businessId.name}
                  </Link>
                ) : (
                  'Deleted takeaway'
                )}
                {b.offerId && <div className="text-[12.5px] text-muted">{b.offerId.title}</div>}
                {(b.note || b.createdBy) && <div className="text-[12.5px] text-muted">{[b.note, b.createdBy?.name].filter(Boolean).join(' · ')}</div>}
              </Td>
              <Td>
                <div className="flex gap-1.5 flex-wrap max-w-[22rem]">
                  {PLACES.filter((p) => b.places.includes(p.key)).map((p) => (
                    <Tag key={p.key} tone={b.hidden[p.key] ? 'warn' : 'info'}>
                      {[p.name, limits(b, p.key)].filter(Boolean).join(': ')}
                    </Tag>
                  ))}
                </div>
                {hidden.length > 0 && (
                  <div className="mt-1.5 text-[12.5px] font-bold text-danger">
                    {[...new Set(hidden.map(([, why]) => why))].map((why) => (
                      <div key={why}>
                        Not showing{hidden.length < b.places.length && ` (${hidden.filter(([, w]) => w === why).map(([p]) => placeName(p)).join(', ')})`}: {why}
                      </div>
                    ))}
                  </div>
                )}
              </Td>
              <Td className="text-[13px] whitespace-nowrap">
                {dateTime(b.startsAt)}
                <div className="text-muted">to {dateTime(b.stoppedAt ?? b.endsAt)}</div>
              </Td>
              <Td>
                <StatusPill status={b.status === 'live' ? 'active' : b.status === 'stopped' ? 'cancelled' : b.status} label={b.status === 'stopped' ? 'Stopped' : undefined} />
              </Td>
              <Td>
                {manage && (
                  <div className="flex gap-2 justify-end">
                    {onChange && (
                      <button className={btn.small} disabled={busy} onClick={() => onChange(b)}>
                        Change
                      </button>
                    )}
                    {onStop && (
                      <button className={`${btn.smallDanger} whitespace-nowrap`} disabled={busy} onClick={() => onStop(b)}>
                        {b.status === 'scheduled' ? 'Cancel' : 'Stop now'}
                      </button>
                    )}
                    {onAgain && b.businessId && (
                      <button className={`${btn.small} whitespace-nowrap`} disabled={busy} onClick={() => onAgain(b)}>
                        Run again
                      </button>
                    )}
                  </div>
                )}
              </Td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}

export default function Boosts({ manage, onOpen }: { manage: boolean; onOpen: (draft: BoostDraft) => void }) {
  const { data, error, reload } = useApi<Current>('/admin/boosts');
  const [showPast, setShowPast] = useState(false);
  const past = useApi<{ boosts: Boost[] }>(showPast ? '/admin/boosts?past=true' : null);
  const action = useAction();

  if (!data) return error ? <Feedback error={error} /> : <Spinner />;

  const order = async (place: BoostPlace, ids: string[]) => {
    await action.run('order', () => api(`/admin/boosts/order/${place}`, { method: 'PUT', body: JSON.stringify({ ids }) }));
    await reload();
  };
  const stop = async (b: Boost) => {
    const name = b.businessId?.name ?? 'this takeaway';
    if (!window.confirm(b.status === 'scheduled' ? `Cancel the boost planned for ${name}?` : `Stop promoting ${name} now?`)) return;
    await action.run(b._id, () => api(`/admin/boosts/${b._id}/stop`, { method: 'POST' }), b.status === 'scheduled' ? `The boost for ${name} is cancelled` : `${name} is no longer boosted`);
    await Promise.all([reload(), past.reload()]);
  };

  return (
    <div className="flex flex-col gap-8">
      <Feedback error={action.error ?? error} notice={action.notice} />
      <section>
        <SectionTitle>Your boosts</SectionTitle>
        {data.boosts.length === 0 ? (
          <EmptyState
            title="No boosts running"
            action={
              manage && (
                <button className={btn.primary} onClick={() => onOpen({})}>
                  <PlusIcon className="w-4 h-4" /> Boost a takeaway
                </button>
              )
            }
          >
            Give a takeaway a kick-start: put it first in the places you choose, for as long as you choose.
          </EmptyState>
        ) : (
          <Rows boosts={data.boosts} manage={manage} busy={!!action.busy} onChange={(b) => onOpen({ from: b, change: true })} onStop={stop} />
        )}
        <button type="button" className={`${btn.link} text-sm mt-3`} onClick={() => setShowPast(!showPast)}>
          {showPast ? 'Hide past boosts' : 'Past boosts'}
        </button>
        {showPast && (
          <div className="mt-3">
            <Feedback error={past.error} />
            {!past.data ? !past.error && <Spinner /> : past.data.boosts.length === 0 ? <p className="text-sm text-muted">None yet.</p> : <Rows boosts={past.data.boosts} manage={manage} busy={!!action.busy} onAgain={(b) => onOpen({ from: b })} />}
          </div>
        )}
      </section>
      <section>
        <SectionTitle>Promoted now, place by place</SectionTitle>
        <p className="text-sm text-muted -mt-2 mb-4">
          In the order customers see them. Paid promotions come first, because that’s what was sold; boosts follow in your order and never use up a paid slot. Everything here is labelled “Promoted” on the site.
        </p>
        <Lineup data={data} manage={manage} busy={!!action.busy} onOrder={order} />
      </section>
    </div>
  );
}
