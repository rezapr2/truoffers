import Link from 'next/link';
import Faq from '@/components/business/Faq';
import PlanPricing from '@/components/business/PlanPricing';
import { monthsFree, vatRate } from '@/lib/pricing';
import { serverApi } from '@/lib/server-api';
import type { Plan } from '@/lib/types';

export const metadata = {
  title: { absolute: 'Pricing for suppliers | TruOffers for Business' },
  description:
    'List your packaging, EPOS, ingredients or service business free in the TruOffers supplier marketplace. Paid plans add featured placement, quote requests and sponsorship.',
  alternates: { canonical: '/business/suppliers/pricing' },
};

function supplierFaqs(plans: Plan[]) {
  const paid = plans.find((p) => p.monthlyPrice > 0);
  const months = paid ? monthsFree(paid) : 0;
  return [
    {
      question: 'Who sees my supplier page?',
      answer:
        'Takeaway owners. The supplier marketplace sits in the For business area of TruOffers and is linked from every owner’s dashboard; customers looking for food offers don’t see it.',
    },
    {
      question: 'How do enquiries reach me?',
      answer:
        'Owners send a quote request from your supplier page. It lands in the lead inbox in your TruOffers dashboard, with their name, email, phone and what they need.',
    },
    {
      question: 'Do the prices include VAT?',
      answer: paid?.pricesIncludeVat
        ? `Yes. Every price on this page includes VAT at ${vatRate(paid)}%.`
        : `No. Prices are shown before VAT; VAT at ${paid ? vatRate(paid) : 20}% is added on top. Each card shows the price including VAT as well.`,
    },
    {
      question: 'How does yearly billing work?',
      answer: `You pay for twelve months up front${months > 0 ? ` and get ${months} month${months === 1 ? '' : 's'} free compared with paying monthly` : ''}.`,
    },
    {
      question: 'How do I get a paid plan?',
      answer: (
        <>
          Create your free supplier listing first, then{' '}
          <Link href="/contact" className="font-bold text-primary">
            get in touch
          </Link>{' '}
          and our team will switch on the plan you want. Franchise, national sponsor and category sponsorship packages are
          arranged the same way.
        </>
      ),
    },
  ];
}

export default async function SupplierPricingPage() {
  const plans = ((await serverApi<Plan[]>('/billing/plans')) || []).filter((p) => p.audience === 'supplier');

  return (
    <div className="mx-auto max-w-7xl px-5 md:px-10 py-10 md:py-14">
      <nav className="text-sm font-bold text-muted mb-6">
        <Link href="/business/suppliers/join" className="hover:text-primary">
          For suppliers
        </Link>{' '}
        / Pricing
      </nav>
      <div className="text-center max-w-2xl mx-auto mb-10">
        <div className="text-[12px] font-extrabold uppercase tracking-wider text-primary mb-3">Pricing for suppliers</div>
        <h1 className="font-display text-4xl md:text-5xl font-extrabold tracking-tight mb-4">Get in front of takeaway owners</h1>
        <p className="text-muted font-semibold text-lg">
          A supplier page is free. Paid plans put you at the top of your category, add quote requests and open up
          sponsorship across the marketplace.
        </p>
      </div>

      <PlanPricing
        plans={plans}
        audience="supplier"
        ctaHref="/register?role=supplier"
        note={<p>Enterprise and national sponsor packages are available for franchises and category sponsorship. <Link href="/contact" className="font-bold text-primary">Contact sales →</Link></p>}
      />

      <div className="max-w-3xl mx-auto mt-16 md:mt-20">
        <Faq title="Supplier pricing questions" items={supplierFaqs(plans)} id="supplier-pricing-faq" />
      </div>

      <p className="text-sm text-muted text-center mt-12">
        Run a takeaway?{' '}
        <Link href="/business/pricing" className="font-bold text-primary">
          See takeaway pricing →
        </Link>
      </p>
    </div>
  );
}
