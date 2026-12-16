import Link from 'next/link';
import Faq from '@/components/business/Faq';
import PlanPricing from '@/components/business/PlanPricing';
import { monthsFree, vatRate } from '@/lib/pricing';
import { serverApi } from '@/lib/server-api';
import type { Plan } from '@/lib/types';
import { SUPPLIERS_ENABLED } from '@/lib/features';

export const metadata = {
  title: { absolute: 'Pricing for takeaways | TruOffers for Business' },
  description:
    'List your takeaway free with 0% commission on orders. Paid plans add unlimited offers, instant publishing, scheduling, coupon codes and insights. Pay monthly or yearly with 2 months free.',
  alternates: { canonical: '/business/pricing' },
};

function pricingFaqs(plans: Plan[]) {
  const paid = plans.find((p) => p.monthlyPrice > 0);
  const free = plans.find((p) => p.monthlyPrice === 0);
  const months = paid ? monthsFree(paid) : 0;
  const offers = free?.limits.maxLiveOffers;
  return [
    {
      question: 'Do you take commission on orders?',
      answer:
        'No, never. Customers order straight from you: through your own website, your ordering provider, by phone or in the shop. Every penny of the order is yours. You only pay for a plan if you want more than the Free plan gives you.',
    },
    {
      question: 'Do the prices include VAT?',
      answer: paid?.pricesIncludeVat
        ? `Yes. Every price on this page includes VAT at ${vatRate(paid)}%.`
        : `No. Prices are shown before VAT; VAT at ${paid ? vatRate(paid) : 20}% is added at checkout. Each card shows the price including VAT too, and every invoice in your dashboard sets out the VAT.`,
    },
    {
      question: 'How does yearly billing work?',
      answer: `You pay for twelve months up front${months > 0 ? ` and get ${months} month${months === 1 ? '' : 's'} free compared with paying monthly` : ''}. You can switch between monthly and yearly from Plan and billing.`,
    },
    {
      question: 'Is the Free plan really free?',
      answer: `Yes, for as long as you like, and no card is needed. You can claim your listing, add your order link and contact details${
        offers && offers > 0 ? `, and run up to ${offers} live offer${offers === 1 ? '' : 's'} at a time` : ''
      }. Offers on Free are checked by our team before they go live.`,
    },
    {
      question: 'When do I start paying?',
      answer:
        'You choose a plan in the last step of claiming your takeaway, but a paid plan only begins once we’ve verified you run the takeaway (usually within a working day). Nothing is charged before then.',
    },
    {
      question: 'Can I change plan or cancel?',
      answer:
        'Yes, any time from Plan and billing. Upgrades start straight away and you pay the difference for the rest of the period. Downgrades and cancellations take effect at the end of the period you’ve paid for, and your listing stays on the Free plan.',
    },
    {
      question: 'How do I pay?',
      answer: 'By card, through Stripe. Your invoices and receipts are in your dashboard under Plan and billing.',
    },
  ];
}

export default async function BusinessPricingPage() {
  const plans = ((await serverApi<Plan[]>('/billing/plans')) || []).filter((p) => p.audience === 'takeaway');

  return (
    <div className="mx-auto max-w-7xl px-5 md:px-10 py-10 md:py-14">
      <div className="text-center max-w-2xl mx-auto mb-10">
        <div className="text-[12px] font-extrabold uppercase tracking-wider text-primary mb-3">Pricing for takeaways</div>
        <h1 className="font-display text-4xl md:text-5xl font-extrabold tracking-tight mb-4">
          0% commission.
          <br />
          One flat price.
        </h1>
        <p className="text-muted font-semibold text-lg">
          Listing is free for good. Paid plans add more live offers, instant publishing, scheduling, coupon codes and
          insights, and you never pay a cut of your orders.
        </p>
      </div>

      <PlanPricing
        plans={plans}
        audience="takeaway"
        ctaHref="/claim-your-business"
        note={<p>You pick your plan in the last step of claiming your takeaway. Paid plans begin once you’re verified.</p>}
      />

      <div className="max-w-3xl mx-auto mt-16 md:mt-20">
        <Faq title="Pricing questions" items={pricingFaqs(plans)} id="pricing-faq" />
      </div>

      <div className="mt-16 bg-brand-deep text-white rounded-3xl px-8 py-10 md:px-12 flex flex-col md:flex-row items-start md:items-center gap-6">
        <div className="flex-1">
          <h2 className="font-display text-2xl font-extrabold mb-2">Start on Free, upgrade when you’re ready</h2>
          <p className="text-[15px] text-leaf-soft/85">Claiming takes a few minutes: find your takeaway, verify by text, and you’re in.</p>
        </div>
        <Link href="/claim-your-business" className="btn-sun font-extrabold px-7 py-3.5 rounded-full whitespace-nowrap">
          Claim your takeaway – free
        </Link>
      </div>

      {SUPPLIERS_ENABLED && (
        <p className="text-sm text-muted text-center mt-8">
          Selling to takeaways?{' '}
          <Link href="/business/suppliers/pricing" className="font-bold text-primary">
            See supplier pricing →
          </Link>
        </p>
      )}
    </div>
  );
}
