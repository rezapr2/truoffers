'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChartIcon, DashboardIcon, MenuIcon, OffersIcon, PlusIcon } from './icons';

/**
 * Phones and small tablets: the pages an owner opens most, within thumb reach, the way MobileTabBar does it for
 * customers. Every one of them is open to staff too; the rest of the dashboard is behind Menu.
 */
export default function OwnerTabBar({ menuOpen, onOpenMenu }: { menuOpen: boolean; onOpenMenu: () => void }) {
  const pathname = usePathname();
  const posting = pathname === '/dashboard/offers/new';
  const tabs = [
    { href: '/dashboard', label: 'Home', icon: DashboardIcon, active: pathname === '/dashboard' },
    { href: '/dashboard/offers', label: 'Offers', icon: OffersIcon, active: pathname.startsWith('/dashboard/offers') && !posting },
    { href: '/dashboard/offers/new', label: 'Post', icon: PlusIcon, active: posting },
    { href: '/dashboard/insights', label: 'Insights', icon: ChartIcon, active: pathname === '/dashboard/insights' },
  ];
  const tab = (active: boolean) =>
    `w-full h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition-colors cursor-pointer ${active ? 'text-primary' : 'text-muted hover:text-ink'}`;

  return (
    <nav
      aria-label="Main pages"
      className="lg:hidden print:hidden fixed bottom-0 inset-x-0 z-40 bg-card/95 backdrop-blur border-t border-line pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
    >
      <ul className="grid grid-cols-5 h-16 max-w-xl mx-auto">
        {tabs.map(({ href, label, icon: Icon, active }) => (
          <li key={href}>
            <Link href={href} aria-current={active ? 'page' : undefined} className={tab(active)}>
              {/* Posting an offer is what the dashboard is for, so it stands out */}
              {href === '/dashboard/offers/new' ? (
                <span className="w-9 h-7 -my-[3px] rounded-full bg-primary text-white flex items-center justify-center">
                  <Icon className="w-[18px] h-[18px]" />
                </span>
              ) : (
                <Icon className="w-[22px] h-[22px]" />
              )}
              {label}
            </Link>
          </li>
        ))}
        <li>
          <button type="button" aria-expanded={menuOpen} onClick={onOpenMenu} className={tab(false)}>
            <MenuIcon className="w-[22px] h-[22px]" />
            Menu
          </button>
        </li>
      </ul>
    </nav>
  );
}
