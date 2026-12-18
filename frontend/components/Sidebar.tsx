'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { accountHref, isStaff, useAuth } from '@/lib/auth-context';
import LoginLink from './LoginLink';
import Logo from './Logo';
import { BellIcon, DashboardIcon, HeartIcon, HelpIcon, LoginIcon, LogoutIcon, ShieldIcon } from './icons';
import { NAV, isNavActive, type NavItem } from './nav';
import ThemeSwitch from './ThemeSwitch';
import { SUPPLIERS_ENABLED } from '@/lib/features';

const itemClass = (active: boolean) =>
  `flex items-center gap-3.5 px-3.5 py-2.5 rounded-2xl text-[15px] transition-colors cursor-pointer w-full text-left ${
    active
      ? 'bg-surface text-ink font-extrabold'
      : 'text-muted hover:text-ink hover:bg-surface/70 font-bold'
  }`;

// The For business area, out of the customer navigation
const BUSINESS_LINKS: [string, string][] = [
  ['/claim-your-business', 'Claim your takeaway'],
  ['/business/pricing', 'Pricing'],
  ...(SUPPLIERS_ENABLED
    ? ([
        ['/business/suppliers', 'Supplier marketplace'],
        ['/business/suppliers/join', 'For suppliers'],
      ] as [string, string][])
    : []),
  ['/business/login', 'Business login'],
];

export default function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { user, logout } = useAuth();
  const pathname = usePathname();

  const isAdmin = isStaff(user);
  // Owners and suppliers already have their business; the For business links are for everyone else
  const showPromo = !user || user.role === 'customer';
  const followed = user?.followedBusinesses.length ?? 0;

  const accountItem: NavItem | null = user
    ? {
        href: accountHref(user),
        label: isAdmin ? 'Admin' : accountHref(user) === '/account' ? 'My account' : 'Dashboard',
        icon: isAdmin ? ShieldIcon : DashboardIcon,
        match: [accountHref(user)],
      }
    : null;
  // The customer's feed of offers from the takeaways they follow
  const followingItem: NavItem | null = user && !isAdmin ? { href: '/following', label: 'Following', icon: BellIcon, match: ['/following'] } : null;
  // Anyone signed in can save offers, staff included
  const savedItem: NavItem | null = user ? { href: '/saved', label: 'Saved', icon: HeartIcon, match: ['/saved'] } : null;

  return (
    <div className="flex flex-col h-full">
      <div className="px-3.5 pt-1 pb-8">
        <Logo />
      </div>

      <nav className="flex flex-col gap-1">
        {[...NAV, ...(savedItem ? [savedItem] : []), ...(followingItem ? [followingItem] : []), ...(accountItem ? [accountItem] : [])].map((item) => {
          const Icon = item.icon;
          const active = isNavActive(item, pathname);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? 'page' : undefined}
              className={itemClass(active)}
            >
              <Icon className="w-5 h-5 flex-none" />
              <span className="flex-1">{item.label}</span>
              {item.href === '/following' && followed > 0 && (
                <span
                  title="Takeaways you follow"
                  className="bg-tint-blue text-primary text-[11px] font-extrabold min-w-5 h-5 px-1.5 rounded-full inline-flex items-center justify-center"
                >
                  {followed}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto flex flex-col gap-1 pt-8">
        {showPromo && (
          <div className="bg-surface rounded-3xl p-5 mb-5">
            <Link href="/business" onClick={onNavigate} className="font-display font-extrabold text-[15px] hover:text-primary">
              For business →
            </Link>
            <p className="text-[12px] text-muted leading-relaxed mt-1 mb-3">List your takeaway free and post offers to hungry locals.</p>
            <ul className="flex flex-col gap-1.5 text-[13.5px] font-bold">
              {BUSINESS_LINKS.map(([href, label]) => (
                <li key={href}>
                  <Link href={href} onClick={onNavigate} className={`hover:text-primary ${pathname === href ? 'text-primary' : 'text-ink-soft'}`}>
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="px-3.5 pb-3 flex items-center justify-between gap-3">
          <span className="text-[13px] font-bold text-muted">Theme</span>
          <ThemeSwitch compact />
        </div>
        <Link href="/contact" onClick={onNavigate} className={itemClass(pathname.startsWith('/contact'))}>
          <HelpIcon className="w-5 h-5 flex-none" />
          Help &amp; information
        </Link>
        {user ? (
          <button
            onClick={() => {
              logout();
              onNavigate?.();
            }}
            className={itemClass(false)}
          >
            <LogoutIcon className="w-5 h-5 flex-none" />
            Log out
          </button>
        ) : (
          <LoginLink onClick={onNavigate} className={itemClass(pathname.startsWith('/login'))}>
            <LoginIcon className="w-5 h-5 flex-none" />
            Log in
          </LoginLink>
        )}
      </div>
    </div>
  );
}
