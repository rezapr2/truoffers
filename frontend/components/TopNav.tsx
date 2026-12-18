'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { accountHref, useAuth } from '@/lib/auth-context';
import LoginLink from './LoginLink';
import Logo from './Logo';
import { BellIcon, HeartIcon, MenuIcon } from './icons';
import LocationPill from './LocationPill';
import ThemeSwitch from './ThemeSwitch';
import { NAV, inBusinessArea, isNavActive, type NavItem } from './nav';

// Home is the logo; the top bar lists the customer sections (Offers, Takeaways).
const LINKS = NAV.filter((item) => item.href !== '/');

/** An icon button in the top bar with its count on the corner, shaped like the account button beside it. */
function IconLink({ href, label, count, active, Icon }: { href: string; label: string; count: number; active: boolean; Icon: NavItem['icon'] }) {
  return (
    <Link
      href={href}
      title={label}
      aria-label={count > 0 ? `${label} (${count})` : label}
      aria-current={active ? 'page' : undefined}
      className={`relative flex-none w-[42px] h-[42px] rounded-2xl inline-flex items-center justify-center text-white transition-colors ${active ? 'bg-white/25' : 'bg-white/12 hover:bg-white/20'}`}
    >
      <Icon className="w-5 h-5" />
      {count > 0 && (
        <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 rounded-full bg-sun text-[#43310A] text-[11px] font-extrabold inline-flex items-center justify-center">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  );
}

/**
 * The customer site's top bar: logo, Offers, Takeaways and the location pill; on the right, "For business" (pricing,
 * suppliers and adding a takeaway live there) and sign-in. On phones the bottom tab bar carries the main sections.
 */
export default function TopNav({ onOpenMenu }: { onOpenMenu: () => void }) {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const dashboardHref = accountHref(user);
  const followed = user?.followedBusinesses.length ?? 0;
  const saved = user?.savedOffers.length ?? 0;
  // Guests and customers get the way into the business side; business accounts already have their dashboard
  const showBusinessLink = !user || user.role === 'customer';

  return (
    <header className="sticky top-0 z-30 bg-brand-deep text-white">
      <div className="mx-auto max-w-7xl flex items-center gap-3 lg:gap-4 xl:gap-8 px-4 md:px-10 h-16 lg:h-20">
        <div className="flex-none">
          <Logo tone="light" />
        </div>

        <nav className="hidden lg:flex items-center gap-1">
          {LINKS.map((item) => {
            const active = isNavActive(item, pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`text-[15px] px-4 py-2 rounded-full transition-colors ${
                  active
                    ? 'bg-white/12 text-white font-extrabold'
                    : 'text-leaf-soft/80 hover:text-white font-bold'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
          <div className="ml-3">
            <LocationPill />
          </div>
        </nav>

        <div className="lg:hidden ml-auto min-w-0">
          <LocationPill compact />
        </div>

        <div className="ml-auto hidden lg:flex items-center gap-2 xl:gap-3">
          {/* Signed in, the bar is full on smaller laptops; the theme is also on the account page */}
          <div className={user ? 'hidden xl:block' : ''}>
            <ThemeSwitch tone="dark" compact />
          </div>
          {showBusinessLink && (
            <Link
              href="/business"
              aria-current={inBusinessArea(pathname) ? 'page' : undefined}
              className={`text-[14px] font-bold px-2 whitespace-nowrap transition-colors ${inBusinessArea(pathname) ? 'text-white' : 'text-sun hover:text-sun-soft'}`}
            >
              For business
            </Link>
          )}
          {user ? (
            <>
              <IconLink href="/saved" label="Saved offers" count={saved} active={pathname === '/saved'} Icon={HeartIcon} />
              <IconLink href="/following" label="Following" count={followed} active={pathname === '/following'} Icon={BellIcon} />
              <Link
                href={dashboardHref}
                className="text-[14px] font-bold px-4 py-2.5 rounded-2xl max-w-28 xl:max-w-40 truncate transition-colors bg-white/12 text-white hover:bg-white/20"
              >
                {user.name.split(' ')[0]}
              </Link>
              <button
                onClick={logout}
                className="text-[14px] font-bold px-4 py-2.5 rounded-2xl border whitespace-nowrap transition-colors cursor-pointer border-white/30 text-white hover:bg-white hover:text-brand-deep"
              >
                Log out
              </button>
            </>
          ) : (
            <LoginLink className="text-[14px] font-extrabold px-5 py-2.5 rounded-full transition-colors border-[1.5px] border-white/50 text-white hover:bg-white hover:text-brand-deep whitespace-nowrap">
              Log in / Sign up
            </LoginLink>
          )}
        </div>

        <button
          aria-label="Open menu"
          onClick={onOpenMenu}
          className="lg:hidden flex-none w-10 h-10 rounded-2xl flex items-center justify-center cursor-pointer bg-white/12 text-white"
        >
          <MenuIcon />
        </button>
      </div>
    </header>
  );
}
