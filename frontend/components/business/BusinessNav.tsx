'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { BUSINESS_NAV, isBusinessNavActive } from '../nav';

/**
 * The For business area's own navigation, under the site's top bar: the owner landing page, pricing, the supplier
 * marketplace and the supplier side, with business login and the claim button.
 */
export default function BusinessNav() {
  const pathname = usePathname();
  const { user } = useAuth();
  const showClaim = (!user || user.role === 'customer' || user.role === 'business_owner') && !pathname.startsWith('/claim-your-business');

  return (
    <div className="sticky top-16 lg:top-20 z-20 bg-card/95 backdrop-blur border-b border-line">
      <div className="mx-auto max-w-7xl flex items-center gap-3 px-4 md:px-10 h-14">
        <span className="hidden md:inline text-[12px] font-extrabold uppercase tracking-wider text-primary mr-2 whitespace-nowrap">For business</span>
        <nav aria-label="For business" className="flex items-center gap-1 overflow-x-auto no-scrollbar -mx-1 px-1 min-w-0">
          {BUSINESS_NAV.map((item) => {
            const active = isBusinessNavActive(item, pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`text-[14px] px-3.5 py-2 rounded-full whitespace-nowrap transition-colors ${
                  active ? 'bg-tint-blue text-primary font-extrabold' : 'text-ink-soft hover:text-ink font-bold'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
          {!user && (
            <Link href="/business/login" className="md:hidden text-[14px] px-3.5 py-2 rounded-full whitespace-nowrap text-ink-soft font-bold">
              Business login
            </Link>
          )}
        </nav>
        <div className="ml-auto hidden md:flex items-center gap-3 flex-none">
          {!user && (
            <Link href="/business/login" className="text-[14px] font-bold text-ink-soft hover:text-primary whitespace-nowrap">
              Business login
            </Link>
          )}
          {showClaim && (
            <Link href="/claim-your-business" className="btn-soft text-[13.5px] font-extrabold px-5 py-2.5 rounded-full whitespace-nowrap">
              Claim your takeaway – free
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
