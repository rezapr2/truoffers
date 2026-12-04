'use client';

import SignInSecurity from '@/components/SignInSecurity';
import { DashboardPage } from '../_components/shared';

export default function SecurityPage() {
  return (
    <DashboardPage title="Sign-in security" subtitle="How you sign in to TruOffers for Business.">
      <SignInSecurity />
    </DashboardPage>
  );
}
