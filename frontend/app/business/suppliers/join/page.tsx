import Link from 'next/link';
import Faq from '@/components/business/Faq';
import { ArrowRightIcon, BadgeCheckIcon, MailIcon, StoreIcon, TagIcon, UsersIcon } from '@/components/icons';
import { money } from '@/lib/pricing';
import { serverApi } from '@/lib/server-api';
import { SUPPLIER_CATEGORY_LABELS } from '@/lib/suppliers';
import type { Plan } from '@/lib/types';

export const metadata = {
  title: { absolute: 'List your supplier business | TruOffers for Business' },
  description:
    'Sell packaging, EPOS, ingredients, recruitment, delivery or accounting to independent UK takeaways. A supplier page is free, and quote requests come straight to you.',
  alternates: { canonical: '/business/suppliers/join' },
};

const SIGN_UP = '/register?role=supplier';

const STEPS = [
  { Icon: UsersIcon, title: 'Create a supplier account', body: 'Free, and it takes a couple of minutes.' },
  { Icon: StoreIcon, title: 'Build your supplier page', body: 'Your category, the area you cover and what you offer.' },
  { Icon: MailIcon, title: 'Get quote requests', body: 'Takeaway owners ask for quotes from your page; they land in your lead inbox.' },
];

const PERKS = [
  { Icon: UsersIcon, title: 'Owners, not browsers', body: 'The marketplace is part of the For business area and linked from every takeaway owner’s dashboard.' },
  { Icon: BadgeCheckIcon, title: 'Verified suppliers', body: 'Our team checks suppliers, and verified ones show a badge owners can trust.' },
  { Icon: TagIcon, title: 'Stand out in your category', body: 'Paid plans add featured placement, sponsorship and territory targeting.' },
];

const FAQS = [
  {
    question: 'Who can list?',
    answer:
      'Businesses that sell to takeaways: packaging, EPOS and tech, ingredients, recruitment, delivery, accounting and similar services. We don’t list food sellers to the public here; takeaways themselves claim their listing on the takeaway side.',
  },
  {
    question: 'What does it cost?',
    answer: (
      <>
        A supplier page is free. Paid plans add featured placement and more ways to reach owners; see{' '}
        <Link href="/business/suppliers/pricing" className="font-bold text-primary">
          supplier pricing
        </Link>
        .
      </>
    ),
  },
  {
    question: 'How do I hear about enquiries?',
    answer: 'Quote requests from owners go to the lead inbox in your TruOffers dashboard, where you can mark them as contacted, won or lost.',
  },
  {
    question: 'I already have an account for my takeaway. Can I use it?',
    answer:
      'Supplier pages need their own supplier account, so takeaways and suppliers each see the tools meant for them. Use a different email address to sign up as a supplier.',
  },
];

/** The landing page behind "List your business" for suppliers; the marketplace itself is for takeaway owners. */
export default async function SupplierJoinPage() {
  const plans = ((await serverApi<Plan[]>('/billing/plans')) || []).filter((p) => p.audience === 'supplier');
  const paid = plans.filter((p) => p.monthlyPrice > 0);
  const from = paid.length ? Math.min(...paid.map((p) => p.monthlyPrice)) : null;

  return (
    <div>
      <section className="bg-brand-deep hero-pattern text-white rounded-b-[2rem] md:rounded-b-[3rem]">
        <div className="mx-auto max-w-6xl px-5 md:px-10 py-14 md:py-20">
          <div className="text-[12px] font-extrabold uppercase tracking-wider text-sun mb-3">TruOffers for suppliers</div>
          <h1 className="font-display text-[34px] md:text-[52px] leading-[1.06] font-extrabold tracking-tight max-w-3xl">
            Sell to independent takeaways across the UK
          </h1>
          <p className="text-[15px] md:text-lg text-leaf-soft/85 mt-4 max-w-2xl leading-relaxed">
            Put your business in front of the owners running takeaways on TruOffers. List free, and quote requests come
            straight to you.
          </p>
          <div className="flex gap-3 flex-wrap mt-8">
            <Link href={SIGN_UP} className="btn-sun text-[15px] font-extrabold px-7 py-3.5 rounded-full">
              List your business – free
            </Link>
            <Link
              href="/business/suppliers/pricing"
              className="border-[1.5px] border-white/50 text-white text-[15px] font-extrabold px-7 py-3.5 rounded-full hover:bg-white hover:text-brand-deep transition-colors"
            >
              See supplier pricing
            </Link>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-5 md:px-10 py-14 md:py-16 flex flex-col gap-16">
        <section>
          <h2 className="font-display text-2xl md:text-[30px] font-extrabold tracking-tight mb-8">How it works</h2>
          <ol className="grid md:grid-cols-3 gap-6">
            {STEPS.map(({ Icon, title, body }, i) => (
              <li key={title} className="flex md:flex-col gap-4">
                <span className="w-12 h-12 rounded-2xl bg-sun-soft text-brand-deep flex items-center justify-center flex-none relative">
                  <Icon className="w-6 h-6" />
                  <span className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-brand-deep text-white text-[11px] font-extrabold flex items-center justify-center">
                    {i + 1}
                  </span>
                </span>
                <div>
                  <div className="font-extrabold text-[16px]">{title}</div>
                  <div className="text-[14px] text-muted mt-0.5">{body}</div>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="grid md:grid-cols-3 gap-4">
          {PERKS.map(({ Icon, title, body }) => (
            <div key={title} className="bg-surface rounded-3xl p-6">
              <Icon className="w-6 h-6 text-primary" />
              <div className="font-extrabold text-[16px] mt-3">{title}</div>
              <p className="text-[14px] text-muted mt-1 leading-relaxed">{body}</p>
            </div>
          ))}
        </section>

        <section>
          <h2 className="font-display text-2xl md:text-[30px] font-extrabold tracking-tight mb-2">Categories owners browse</h2>
          <p className="text-muted font-semibold mb-6">Don’t see yours? List anyway and tell us what you offer.</p>
          <div className="flex gap-2 flex-wrap">
            {Object.values(SUPPLIER_CATEGORY_LABELS).map((label) => (
              <span key={label} className="text-sm font-bold px-4 py-2.5 rounded-full bg-card border border-line">
                {label}
              </span>
            ))}
          </div>
        </section>

        <section className="bg-leaf-soft rounded-[2rem] px-7 py-9 md:px-12 md:py-12 flex flex-col md:flex-row md:items-center gap-6">
          <div className="flex-1">
            <h2 className="font-display text-2xl md:text-[30px] font-extrabold tracking-tight">Free to list</h2>
            <p className="text-ink-soft font-semibold mt-2 max-w-xl">
              {from !== null
                ? `Your supplier page is free. Paid plans from ${money(from)}/mo${paid[0]?.pricesIncludeVat ? '' : ' + VAT'} add featured placement, quote requests and sponsorship.`
                : 'Your supplier page is free. Paid plans add featured placement, quote requests and sponsorship.'}
            </p>
          </div>
          <Link href="/business/suppliers/pricing" className="group inline-flex items-center gap-2 font-extrabold text-primary whitespace-nowrap">
            Compare supplier plans <ArrowRightIcon className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" />
          </Link>
        </section>

        <div className="max-w-3xl w-full mx-auto">
          <Faq title="Questions from suppliers" items={FAQS} id="supplier-faq" />
        </div>

        <section className="bg-brand-deep text-white rounded-3xl px-8 py-10 md:px-12 flex flex-col md:flex-row items-start md:items-center gap-6">
          <div className="flex-1">
            <h2 className="font-display text-2xl font-extrabold mb-2">Ready to meet takeaway owners?</h2>
            <p className="text-[15px] text-leaf-soft/85">Create your supplier page in a few minutes.</p>
          </div>
          <Link href={SIGN_UP} className="btn-sun font-extrabold px-7 py-3.5 rounded-full whitespace-nowrap">
            List your business
          </Link>
        </section>

        <p className="text-sm text-muted text-center -mt-8">
          Already listed?{' '}
          <Link href="/business/login" className="font-bold text-primary">
            Business login →
          </Link>
        </p>
      </div>
    </div>
  );
}
