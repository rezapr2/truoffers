'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Alert, btn, PageHeader, Spinner } from '@/components/ui';
import { useBusiness, type ManageData } from '@/lib/business-context';
import { date } from '@/lib/format';

/**
 * A dashboard page. The content is a size container: pages use @-variants (@lg:, @3xl:), not sm: or lg:, so they follow
 * the room they really have. Roughly, by screen: phone 350px, tablet 690px, 1024px laptop 620px (the sidebar is there
 * by then), 1280px laptop 860px.
 */
export function DashboardPage({ title, subtitle, actions, children }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="px-5 md:px-10 lg:px-8 xl:px-10 py-6 md:py-8 max-w-6xl w-full">
      <PageHeader title={title} subtitle={subtitle} actions={actions} />
      <div className="@container">{children}</div>
    </div>
  );
}

/** The bordered box around a list of ListRows. */
export function List({ children }: { children: ReactNode }) {
  return <div className="border border-line rounded-3xl overflow-hidden">{children}</div>;
}

/**
 * A row of a list (invoices, promotions, deals). In one line where there's room; on a phone the status sits beside the
 * lead, and the title and details get the full width under them instead of being squeezed out.
 */
export function ListRow({ lead, title, details = [], status, action }: { lead: ReactNode; title?: ReactNode; details?: ReactNode[]; status: ReactNode; action?: ReactNode }) {
  const shown = details.filter(Boolean);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 @lg:px-5 py-3.5 border-t border-line first:border-t-0 text-sm @3xl:flex @3xl:py-3">
      <span className="font-bold @3xl:w-40 @3xl:flex-none">{lead}</span>
      {title && <span className="col-span-2 min-w-0 wrap-anywhere @3xl:flex-1 @3xl:truncate">{title}</span>}
      {shown.length > 0 && (
        <span className={`text-muted flex flex-wrap gap-x-3 @3xl:flex-nowrap @3xl:gap-x-4 @3xl:whitespace-nowrap ${action ? '' : 'col-span-2'}`}>
          {shown.map((detail, i) => (
            <span key={i}>{detail}</span>
          ))}
        </span>
      )}
      <span className="col-start-2 row-start-1 justify-self-end">{status}</span>
      {action && <span className="col-start-2 justify-self-end">{action}</span>}
    </div>
  );
}

/** Pages only owners can use (plan, promotions): staff see why instead. */
export function OwnerOnly({ children, pageTitle }: { children: ReactNode; pageTitle?: string }) {
  const { isOwner, manage, loading } = useBusiness();
  if (!manage) return loading ? <Spinner /> : null;
  if (!isOwner && manage.myRole !== 'staff_override') {
    const message = <Alert tone="info" title="Owners only">Ask an owner of the business to do this. Staff can post and edit offers and the profile.</Alert>;
    // Guarding a whole page: keep the page heading around the message
    return pageTitle ? <DashboardPage title={pageTitle}>{message}</DashboardPage> : message;
  }
  return <>{children}</>;
}

/** Spec dashboard home: "verification status banner with next step". */
export function VerificationBanner({ manage, compact = false }: { manage: ManageData; compact?: boolean }) {
  const { business, openClaim, pendingChanges } = manage;
  const level = business.verificationLevel;
  const link = (label: string) => (
    <Link href="/dashboard/verification" className={btn.small}>
      {label}
    </Link>
  );

  if (business.frozen || openClaim?.status === 'disputed') {
    return (
      <Alert tone="danger" title="Changes are paused" action={link('See details')}>
        Someone else has also proved access to the shop’s phone line. Our team is reviewing who runs the business.
      </Alert>
    );
  }
  if (level >= 2) {
    if (business.status === 'unpublished') {
      return (
        <Alert tone="warning" title="Your listing is off the site" action={<Link href="/dashboard/support" className={btn.small}>Contact us</Link>}>
          Customers can’t see it or your offers at the moment. Nothing has been deleted.
        </Alert>
      );
    }
    if (manage.reverificationDue) return <Alert tone="warning" title="Time to re-verify" action={link('Verify again')}>It has been a year since you were verified. Your badge stays while you confirm.</Alert>;
    if (pendingChanges.length) {
      const fields = [...new Set(pendingChanges.flatMap((c) => c.changes.map((f) => f.field.replace('orderUrl', 'order link'))))].join(', ');
      return <Alert tone="info" title="A change is waiting for a moderator">Your change to {fields} goes live once a moderator approves it. Your badge stays meanwhile.</Alert>;
    }
    if (compact) return null;
    return (
      <Alert tone="success" title="✓ TruOffers verified">
        Your offers can go live{manage.plan.autoApprove ? ' straight away' : ' after a quick check by our team'}.
        {!manage.plan.autoApprove && ' Upgrade to Standard to publish without waiting.'}
      </Alert>
    );
  }
  if (!openClaim || ['rejected', 'expired', 'withdrawn'].includes(openClaim.status)) {
    return (
      <Alert tone="warning" title="Not verified yet" action={link('Start verification')}>
        {openClaim?.status === 'rejected' ? `Your last claim was not approved${openClaim.notes ? `: ${openClaim.notes}` : '.'} ` : ''}
        Verify that you run the business to put offers live, choose a plan and promote.
      </Alert>
    );
  }
  if (openClaim.status === 'info_requested') {
    return (
      <Alert tone="warning" title="We need a little more information" action={link('Add information')}>
        Please reply by {date(openClaim.expiresAt)} or the claim will close.
      </Alert>
    );
  }
  if (openClaim.status === 'pending') {
    return (
      <Alert tone="info" title="Verification in review">
        A moderator is checking your evidence, usually within 1 working day. You can edit your profile and save offers as drafts; they go live once you are verified.
      </Alert>
    );
  }
  return (
    <Alert tone="warning" title={openClaim.phoneOtpPassed ? 'Add your evidence and submit' : 'Finish the phone check'} action={link('Continue')}>
      {openClaim.phoneOtpPassed
        ? 'You proved the shop phone line. Add one more piece of evidence and submit it for review.'
        : 'We send a code to the phone number on your listing to prove you run the shop.'}
    </Alert>
  );
}

/** "3 of 5 live offers", with the upgrade prompt when the limit is reached. */
export function PlanUsage({ manage }: { manage: ManageData }) {
  const max = manage.plan.limits.maxLiveOffers;
  const used = manage.usage.liveOffers;
  const unlimited = max < 0;
  const pct = unlimited ? 100 : Math.min(100, Math.round((used / Math.max(1, max)) * 100));
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 mb-2">
        <span className="text-sm font-bold">
          {manage.plan.name} plan · {unlimited ? `${used} live offers (unlimited)` : `${used} of ${max} live offers used`}
        </span>
        {manage.myRole === 'owner' && (
          <Link href="/dashboard/billing" className="text-[13px] font-bold text-primary py-2 -my-2">
            {unlimited ? 'Manage plan' : 'Upgrade'}
          </Link>
        )}
      </div>
      <div className="h-2 bg-page rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${!unlimited && used >= max ? 'bg-accent' : 'bg-primary'}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function UpgradeHint({ children }: { children: ReactNode }) {
  const { isOwner } = useBusiness();
  return (
    <Alert tone="warning" action={isOwner ? <Link href="/dashboard/billing" className={btn.small}>See plans</Link> : undefined}>
      {children}
    </Alert>
  );
}
