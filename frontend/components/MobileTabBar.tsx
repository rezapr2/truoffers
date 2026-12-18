'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { accountHref, useAuth } from '@/lib/auth-context';
import LoginLink from './LoginLink';
import { BellIcon, HeartIcon, HomeIcon, OffersIcon, UserIcon } from './icons';

/**
 * Phones: the main customer actions as a fixed bar at the bottom (thumb reach), so browsing deals never needs the
 * menu. The menu button stays for everything else (takeaways, For business, help).
 */
export default function MobileTabBar() {
  const { user } = useAuth();
  const pathname = usePathname();
  const followed = user?.followedBusinesses.length ?? 0;
  const account = user ? accountHref(user) : '/login';

  const tab = (active: boolean) =>
    `relative flex flex-col items-center justify-center gap-0.5 h-full text-[11px] font-bold transition-colors ${active ? 'text-primary' : 'text-muted hover:text-ink'}`;
  const icon = 'w-[22px] h-[22px]';

  const accountActive = ['/account', '/login', '/dashboard', '/admin'].some((p) => pathname.startsWith(p));
  // An offer page has its own bottom bar (copy code, order, call) in this place
  if (pathname.startsWith('/offer/')) return null;

  return (
    <nav aria-label="Main" className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-card/95 backdrop-blur border-t border-line pb-[env(safe-area-inset-bottom)]">
      <ul className="grid grid-cols-5 h-16">
        <li>
          <Link href="/" aria-current={pathname === '/' ? 'page' : undefined} className={tab(pathname === '/')}>
            <HomeIcon className={icon} />
            Home
          </Link>
        </li>
        <li>
          <Link href="/offers" aria-current={pathname.startsWith('/offer') ? 'page' : undefined} className={tab(pathname.startsWith('/offer'))}>
            <OffersIcon className={icon} />
            Offers
          </Link>
        </li>
        <li>
          <Link href="/saved" aria-current={pathname === '/saved' ? 'page' : undefined} className={tab(pathname === '/saved')}>
            <HeartIcon className={icon} />
            Saved
          </Link>
        </li>
        <li>
          <Link href="/following" aria-current={pathname === '/following' ? 'page' : undefined} className={tab(pathname === '/following')}>
            <span className="relative">
              <BellIcon className={icon} />
              {followed > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-4 h-4 px-1 rounded-full bg-sun text-[#43310A] text-[10px] font-extrabold inline-flex items-center justify-center">
                  {followed}
                </span>
              )}
            </span>
            Following
          </Link>
        </li>
        <li>
          {user ? (
            <Link href={account} aria-current={accountActive ? 'page' : undefined} className={tab(accountActive)}>
              <UserIcon className={icon} />
              Account
            </Link>
          ) : (
            <LoginLink className={tab(accountActive)}>
              <UserIcon className={icon} />
              Account
            </LoginLink>
          )}
        </li>
      </ul>
    </nav>
  );
}
