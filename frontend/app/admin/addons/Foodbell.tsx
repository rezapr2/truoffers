'use client';

import { useState } from 'react';
import { ClickIcon, EyeIcon, PhoneIcon } from '@/components/icons';
import { Alert, btn, Detail, inputClass, Spinner, StatStrip } from '@/components/ui';
import type { FoodbellLead, FoodbellPlace, FoodbellReason } from '@/lib/addons';
import { api } from '@/lib/api';
import { dateTime, plural } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';
import { Table, Td, Th } from '../_components/admin-ui';

const PLACES: Record<FoodbellPlace, string> = { home: 'Dashboard home', profile: 'Profile, by the order link', offer_posted: 'After posting an offer', addons: 'Add-ons page' };
const REASONS: Record<FoodbellReason, string> = {
  no_link: 'No order link',
  broken: 'Their order link didn’t open',
  invalid: 'Their order link isn’t a web address',
  mismatch: 'Their order link isn’t on their website or an ordering site we know',
};

interface Count {
  total: number;
  takeaways: number;
}
interface Counts {
  views: Count;
  clicks: Count;
  leads: Count;
}
interface Stats {
  onSale: boolean;
  leadEmail?: string;
  all: Counts;
  places: (Counts & { place: FoodbellPlace })[];
  tests: Counts;
}

/** What the owner checked and agreed to, for the order's drawer. */
export function LeadDetails({ lead }: { lead: FoodbellLead }) {
  return (
    <>
      <Detail label="Takeaway">{lead.takeaway}</Detail>
      <Detail label="Owner">{lead.name ?? 'Deleted their account'}</Detail>
      <Detail label="Agreed">
        {dateTime(lead.agreedAt)}
        <span className="block text-[12.5px] text-muted">“{lead.wording}”</span>
      </Detail>
      <Detail label="Asked from">{PLACES[lead.place]}</Detail>
      <Detail label="Why they saw it">
        <span className="wrap-anywhere">
          {REASONS[lead.reason]}
          {lead.orderUrl ? `: ${lead.orderUrl}` : ''}
        </span>
      </Detail>
    </>
  );
}

/** Whether the lead reached the Foodbell team, and a way to send it again. */
export function LeadEmail({ orderId, lead, open, onSent }: { orderId: string; lead: FoodbellLead; open: boolean; onSent: () => Promise<void> }) {
  const action = useAction();
  const problem = {
    sent: null,
    logged: 'Email isn’t set up in Settings yet, so this only went to the email log.',
    disabled: 'The “Foodbell lead” email is switched off in Notifications.',
    failed: 'The email didn’t go through.',
    no_address: 'There was no address to send it to. Enter one in Prices.',
  }[lead.emailResult ?? 'no_address'];
  const again = open && !!lead.name && (
    <button
      type="button"
      className={btn.small}
      disabled={!!action.busy}
      onClick={async () => {
        if (await action.run('send', () => api(`/admin/addons/orders/${orderId}/send-lead`, { method: 'POST' }))) await onSent();
      }}
    >
      {problem ? 'Send it now' : 'Send it again'}
    </button>
  );
  return (
    <Alert className="mb-6" tone={action.error ? 'danger' : problem ? 'warning' : 'success'} title={problem ? 'Not sent to the Foodbell team' : 'Sent to the Foodbell team'} action={again}>
      {action.error ?? problem ?? `To ${lead.emailedTo}, ${dateTime(lead.emailedAt!)}`}
    </Alert>
  );
}

/** How many owners were shown Foodbell, tapped the button, and asked. */
export default function FoodbellStats() {
  const [days, setDays] = useState(30);
  const { data, error } = useApi<Stats>(`/admin/addons/foodbell?days=${days}`);
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <Spinner />;
  const { all, tests } = data;
  const note = ({ takeaways }: Count) => (takeaways ? { text: `from ${plural(takeaways, 'takeaway')}`, tone: 'neutral' as const } : undefined);
  const tested = tests.views.total + tests.clicks.total + tests.leads.total > 0;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <p className="text-sm text-muted max-w-2xl">
          Shown to owners whose takeaway has no order link or an order link problem, and never to Foodbell partners. {data.leadEmail ? `Leads go to ${data.leadEmail}.` : ''}
        </p>
        <select aria-label="Period" className={`${inputClass} w-auto!`} value={days} onChange={(e) => setDays(Number(e.target.value))}>
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
          <option value={365}>Last year</option>
        </select>
      </div>
      {!data.onSale && (
        <Alert tone="warning" title="Off sale">
          Only test takeaways see it. Switch it on in Prices.
        </Alert>
      )}
      <StatStrip
        stats={[
          { icon: EyeIcon, tint: 'blue', label: 'Views', value: all.views.total, note: note(all.views) },
          { icon: ClickIcon, tint: 'peach', label: 'Clicks', value: all.clicks.total, note: note(all.clicks) },
          { icon: PhoneIcon, tint: 'mint', label: 'Leads', value: all.leads.total, note: note(all.leads) },
        ]}
      />
      <Table minWidth={420}>
        <thead className="bg-surface">
          <tr>
            <Th>Where</Th>
            <Th>Views</Th>
            <Th>Clicks</Th>
            <Th>Leads</Th>
          </tr>
        </thead>
        <tbody>
          {data.places.map((p) => (
            <tr key={p.place} className="border-t border-line">
              <Td className="font-semibold">{PLACES[p.place]}</Td>
              <Td>{p.views.total}</Td>
              <Td>{p.clicks.total}</Td>
              <Td>{p.leads.total}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
      {tested && (
        <p className="text-sm text-muted">
          Tests, not counted above: {plural(tests.views.total, 'view')}, {plural(tests.clicks.total, 'click')} and {plural(tests.leads.total, 'lead')}.
        </p>
      )}
    </div>
  );
}
