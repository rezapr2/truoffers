'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { WorkspaceFrame } from '@/components/AppShell';
import BusinessSidebar from '@/components/BusinessSidebar';
import Logo from '@/components/Logo';
import OwnerTabBar from '@/components/OwnerTabBar';
import { btn, Card, Spinner, StatusPill } from '@/components/ui';
import { BellIcon, LogoutIcon } from '@/components/icons';
import { api } from '@/lib/api';
import { isStaff, useAuth } from '@/lib/auth-context';
import { BusinessProvider, useBusiness } from '@/lib/business-context';
import { useApi } from '@/lib/hooks';
import { date } from '@/lib/format';
import LeadsTab from '../LeadsTab';
import SignInSecurity from '@/components/SignInSecurity';

interface MyClaim {
  _id: string;
  status: string;
  kind: string;
  business?: { name: string; slug: string; town?: string };
  createdAt: string;
  notes?: string;
}

/** Signed in, but not on any business's team yet: claim or add one, and see claims in progress. */
function NoBusiness() {
  const { data: claims } = useApi<MyClaim[]>('/claims/mine');
  const open = (claims ?? []).filter((c) => ['draft', 'pending', 'info_requested', 'disputed'].includes(c.status));
  return (
    <div className="max-w-2xl mx-auto px-5 py-14">
      <h1 className="font-display text-3xl font-extrabold mb-3">Let’s get your takeaway on TruOffers</h1>
      <p className="text-muted mb-8">Claim your listing, or add your takeaway if it isn’t listed yet. We check you run it, then your offers can go live.</p>
      <Link href="/claim-your-business" className={btn.primary}>
        Claim or add your business
      </Link>
      {open.length > 0 && (
        <div className="mt-10">
          <h2 className="font-display text-lg font-extrabold mb-3">Your claims</h2>
          <div className="flex flex-col gap-3">
            {open.map((c) => (
              <Card key={c._id} className="flex items-center gap-4 flex-wrap">
                <div className="flex-1 min-w-0">
                  <div className="font-extrabold">{c.business?.name}</div>
                  <div className="text-[13px] text-muted">Started {date(c.createdAt)}</div>
                </div>
                <StatusPill status={c.status} label={c.status === 'draft' ? 'In progress' : undefined} />
                <Link href={`/claim-your-business?claim=${c._id}`} className={btn.small}>
                  Continue
                </Link>
              </Card>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Notifications, with how many are unread: in the header on phones, where the sidebar is a tap away. */
function NotificationsLink({ unread }: { unread: number }) {
  return (
    <Link
      href="/dashboard/notifications"
      aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
      className="relative w-11 h-11 rounded-2xl bg-surface flex items-center justify-center"
    >
      <BellIcon className="w-5 h-5" />
      {unread > 0 && (
        <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-sun text-[#43310A] text-[11px] font-extrabold inline-flex items-center justify-center">
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </Link>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  const { businesses, loading, business } = useBusiness();
  const pathname = usePathname();
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    void api<{ count: number }>('/notifications/unread-count').then((r) => setUnread(r.count)).catch(() => {});
  }, [pathname]);
  if (loading && !business) return <Spinner />;
  if (businesses.length === 0 && pathname !== '/dashboard/notifications') return <NoBusiness />;
  return (
    <WorkspaceFrame
      sidebar={(close) => <BusinessSidebar unread={unread} onNavigate={close} />}
      headerActions={<NotificationsLink unread={unread} />}
      tabBar={({ open, show }) => <OwnerTabBar menuOpen={open} onOpenMenu={show} />}
    >
      {children}
    </WorkspaceFrame>
  );
}

/** Suppliers keep their lead inbox (supplier dashboards wait for phase 2). */
function SupplierDashboard() {
  const { logout } = useAuth();
  return (
    <WorkspaceFrame
      sidebar={() => (
        <div className="flex flex-col gap-6 min-h-full">
          <Logo />
          <div className="mt-auto">
            <button onClick={logout} className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-[14px] font-bold text-muted-2 hover:bg-surface cursor-pointer">
              <LogoutIcon className="w-5 h-5" /> Log out
            </button>
          </div>
        </div>
      )}
    >
      <div className="px-5 md:px-10 py-8">
        <h1 className="font-display text-2xl font-extrabold mb-6">Leads</h1>
        <LeadsTab />
        <h2 className="font-display text-xl font-extrabold mt-12 mb-4">Sign-in security</h2>
        <SignInSecurity />
      </div>
    </WorkspaceFrame>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (loading) return;
    if (!user) router.replace(`/business/login?next=${encodeURIComponent(pathname)}`);
    else if (isStaff(user) && !user.impersonatedBy) router.replace('/admin');
  }, [loading, user, router, pathname]);

  if (loading || !user || (isStaff(user) && !user.impersonatedBy)) return <Spinner />;
  // .owner-area: touch sizes and card padding for this area only (globals.css)
  return (
    <div className="owner-area">
      {user.role === 'supplier' ? (
        <SupplierDashboard />
      ) : (
        <BusinessProvider>
          <Frame>{children}</Frame>
        </BusinessProvider>
      )}
    </div>
  );
}
