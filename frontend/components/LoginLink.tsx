'use client';

import Link from 'next/link';
import { Suspense } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

// Pages that aren't worth coming back to after signing in: the homepage (customers go to their Following feed
// instead) and the sign-in pages themselves
const NO_RETURN = ['/', '/login', '/business/login', '/register', '/forgot-password', '/reset-password'];

/** "/login", carrying the current page so signing in brings the customer back to it. */
export function loginHrefFor(pathname: string, search = ''): string {
  if (NO_RETURN.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return '/login';
  return `/login?next=${encodeURIComponent(`${pathname}${search ? `?${search}` : ''}`)}`;
}

function WithReturn(props: Omit<React.ComponentProps<typeof Link>, 'href'>) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  return <Link {...props} href={loginHrefFor(pathname, search)} />;
}

/** The "Log in" link in the top bar and menu. Reading the query string needs a Suspense boundary on static pages. */
export default function LoginLink(props: Omit<React.ComponentProps<typeof Link>, 'href'>) {
  return (
    <Suspense fallback={<Link {...props} href="/login" />}>
      <WithReturn {...props} />
    </Suspense>
  );
}
