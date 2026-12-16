import Link from 'next/link';
import DashboardPreview from '@/components/business/DashboardPreview';
import Faq from '@/components/business/Faq';
import { ArrowRightIcon, BadgeCheckIcon, ChartIcon, CheckIcon, ExternalIcon, OffersIcon, PhoneIcon, PricingIcon, SearchIcon, TruckIcon } from '@/components/icons';
import { money, yearlySavingLabel } from '@/lib/pricing';
import { serverApi } from '@/lib/server-api';
import type { Plan, Testimonial } from '@/lib/types';
import { SUPPLIERS_ENABLED } from '@/lib/features';

export const metadata = {
  title: { absolute: 'TruOffers for Business – 0% commission, orders straight to your own site' },
  description:
    'Claim your takeaway free, post offers to hungry locals nearby and send every order to your own website or phone line. 0% commission, verified listing and insights.',
  alternates: { canonical: '/business' },
};

const CLAIM = '/claim-your-business';

const STEPS = [
  { Icon: SearchIcon, title: 'Find your takeaway', body: 'Many are already listed and just need claiming. Not there? Add it in a minute.' },
  { Icon: PhoneIcon, title: 'Verify by text', body: 'We send a code to the shop phone. Our team checks the rest, usually within a working day.' },
  { Icon: OffersIcon, title: 'Post offers, take orders', body: 'Locals find your deals and order direct from you. You keep the whole order.' },
];

const VALUE = [
  { Icon: PricingIcon, title: '0% commission', body: 'No cut of your orders, ever. Free to list; paid plans are a flat monthly price.' },
  { Icon: ExternalIcon, title: 'Orders go to your own site', body: 'Every offer links to your website, ordering provider or phone line, not ours.' },
  { Icon: BadgeCheckIcon, title: 'The verified badge', body: 'Show customers your deals come from the real shop, not a copycat listing.' },
  { Icon: ChartIcon, title: 'Insights that matter', body: 'See which offers get views, saves and order clicks, so you know what to run again.' },
];

const FAQS = [
  {
    question: 'How much does TruOffers cost?',
    answer: (
      <>
        Listing is free for good, with 0% commission on orders. Paid plans add more live offers, instant publishing and
        insights for a flat monthly or yearly price.{' '}
        <Link href="/business/pricing" className="font-bold text-primary">
          See pricing
        </Link>
        .
      </>
    ),
  },
  {
    question: 'Do customers order through TruOffers?',
    answer:
      'No. TruOffers helps customers find your offers; the order happens with you: through your own website, your ordering provider, by phone or in the shop. We never sit between you and your customer, so there’s nothing to take a cut of.',
  },
  {
    question: 'My takeaway is already on TruOffers. Is that a problem?',
    answer:
      'Not at all: that’s why it’s called claiming. Search for it, prove you run it with a code sent to the shop phone, and the listing becomes yours to manage.',
  },
  {
    question: 'How long does verification take?',
    answer:
      'The phone check is instant. After that you add one piece of evidence, such as a recent business document or your Food Hygiene Rating listing, and a moderator reviews it, usually within one working day.',
  },
  {
    question: 'Do I need a website?',
    answer:
      'No. Offers can be redeemed by ordering online, calling the shop, using a coupon code or showing the offer in store. If you have a website or ordering provider, your order button links straight to it.',
  },
  {
    question: 'Can my staff help run the listing?',
    answer: 'Yes. Invite your team from the dashboard: staff can post offers and edit the profile, while owners also manage the plan and promotions. Businesses with more than one shop can manage their branches in one place.',
  },
];

function PricingSummary({ plans }: { plans: Plan[] }) {
  const saving = yearlySavingLabel(plans);
  return (
    <section className="bg-surface rounded-[2rem] px-6 py-10 md:px-12 md:py-14" aria-labelledby="pricing-heading">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
        <div>
          <h2 id="pricing-heading" className="font-display text-2xl md:text-[30px] font-extrabold tracking-tight">
            Simple pricing, no commission
          </h2>
          <p className="text-muted font-semibold mt-2 max-w-xl">
            Start free. Upgrade when you want more offers and features{saving ? `, or pay yearly and get ${saving}` : ''}.
          </p>
        </div>
        <Link href="/business/pricing" className="group inline-flex items-center gap-2 font-extrabold text-primary whitespace-nowrap">
          Compare all plans <ArrowRightIcon className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" />
        </Link>
      </div>
      <div className={`grid gap-4 ${plans.length >= 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
        {plans.map((plan) => (
          <div key={plan._id} className={`bg-card rounded-3xl p-6 border flex flex-col ${plan.badgeText ? 'border-primary ring-2 ring-primary' : 'border-line'}`}>
            <div className="flex items-center gap-2">
              <h3 className="font-display text-lg font-extrabold">{plan.name}</h3>
              {plan.badgeText && (
                <span className="text-[10.5px] font-extrabold uppercase bg-sun text-[#43310A] px-2.5 py-0.5 rounded-full">{plan.badgeText}</span>
              )}
            </div>
            <div className="font-display text-3xl font-extrabold mt-2">
              {money(plan.monthlyPrice)}
              {plan.monthlyPrice > 0 && (
                <span className="text-sm font-sans text-muted font-bold">
                  /mo{plan.pricesIncludeVat ? ' incl. VAT' : ' + VAT'}
                </span>
              )}
            </div>
            {plan.bestFor && <div className="text-[13px] font-bold text-muted">{plan.bestFor}</div>}
            <ul className="text-[13.5px] font-semibold text-ink-soft space-y-1.5 mt-4">
              {plan.features.slice(0, 4).map((f) => (
                <li key={f} className="flex gap-2">
                  <CheckIcon className="w-4 h-4 text-verified flex-none mt-0.5" /> {f}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

function Testimonials({ items }: { items: Testimonial[] }) {
  return (
    <section aria-labelledby="testimonials-heading">
      <h2 id="testimonials-heading" className="font-display text-2xl md:text-[30px] font-extrabold tracking-tight mb-8">
        From takeaway owners
      </h2>
      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {items.slice(0, 6).map((t) => (
          <figure key={`${t.author}-${t.business}`} className="bg-card border border-line rounded-3xl p-7 flex flex-col">
            <blockquote className="text-[15.5px] font-semibold text-ink leading-relaxed flex-1">“{t.quote}”</blockquote>
            <figcaption className="mt-5 flex items-center gap-3">
              <span className="w-10 h-10 rounded-full bg-sun-soft text-brand-deep font-display font-extrabold flex items-center justify-center" aria-hidden="true">
                {t.author.charAt(0)}
              </span>
              <span>
                <span className="block font-extrabold text-[14px]">{t.author}</span>
                <span className="block text-[13px] text-muted font-bold">
                  {t.business}
                  {t.town ? `, ${t.town}` : ''}
                </span>
              </span>
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}

/**
 * The For business landing page, for takeaway owners: why list (0% commission, orders to your own site), how
 * claiming works, the dashboard, pricing, owners' words and questions. "Add your business" links land here.
 */
export default async function BusinessPage() {
  const [plans, testimonials] = await Promise.all([serverApi<Plan[]>('/billing/plans'), serverApi<Testimonial[]>('/content/testimonials')]);
  const takeawayPlans = (plans || []).filter((p) => p.audience === 'takeaway');

  return (
    <div>
      <section className="bg-brand-deep hero-pattern text-white rounded-b-[2rem] md:rounded-b-[3rem]">
        <div className="mx-auto max-w-6xl px-5 md:px-10 py-14 md:py-20">
          <div className="text-[12px] font-extrabold uppercase tracking-wider text-sun mb-3">TruOffers for Business</div>
          <h1 className="font-display text-[36px] md:text-[56px] leading-[1.04] font-extrabold tracking-tight max-w-3xl">
            More orders to your own site. <span className="text-sun">0% commission.</span>
          </h1>
          <p className="text-[15px] md:text-lg text-leaf-soft/85 mt-5 max-w-2xl leading-relaxed">
            Post your offers where hungry locals are looking. They order straight from your website or phone line, and
            you keep every penny of every order.
          </p>
          <div className="flex gap-3 flex-wrap mt-8">
            <Link href={CLAIM} className="btn-sun text-[15px] font-extrabold px-7 py-3.5 rounded-full">
              Claim your takeaway – free
            </Link>
            <Link
              href="/business/pricing"
              className="border-[1.5px] border-white/50 text-white text-[15px] font-extrabold px-7 py-3.5 rounded-full hover:bg-white hover:text-brand-deep transition-colors"
            >
              See pricing
            </Link>
          </div>
          <ul className="flex flex-wrap gap-x-6 gap-y-2 mt-7 text-[13.5px] font-bold text-leaf-soft/90">
            {['Free plan for good', 'No contract', 'No card needed to start'].map((t) => (
              <li key={t} className="flex items-center gap-1.5">
                <CheckIcon className="w-4 h-4 text-sun" /> {t}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-5 md:px-10 py-14 md:py-20 flex flex-col gap-16 md:gap-20">
        <section className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4" aria-label="Why TruOffers">
          {VALUE.map(({ Icon, title, body }) => (
            <div key={title} className="bg-surface rounded-3xl p-6">
              <span className="w-11 h-11 rounded-2xl bg-card text-primary flex items-center justify-center">
                <Icon className="w-6 h-6" />
              </span>
              <div className="font-extrabold text-[16px] mt-4">{title}</div>
              <p className="text-[14px] text-muted mt-1 leading-relaxed">{body}</p>
            </div>
          ))}
        </section>

        <section aria-labelledby="how-heading">
          <h2 id="how-heading" className="font-display text-2xl md:text-[30px] font-extrabold tracking-tight mb-8">
            How it works
          </h2>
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
                  <div className="text-[14px] text-muted mt-0.5 leading-relaxed">{body}</div>
                </div>
              </li>
            ))}
          </ol>
          <Link href={CLAIM} className="inline-flex items-center gap-2 mt-8 font-extrabold text-primary group">
            Start with step 1 <ArrowRightIcon className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" />
          </Link>
        </section>

        <section aria-labelledby="dashboard-heading">
          <h2 id="dashboard-heading" className="font-display text-2xl md:text-[30px] font-extrabold tracking-tight">
            Your dashboard
          </h2>
          <p className="text-muted font-semibold mt-2 mb-8 max-w-2xl">Everything you need to run offers, on your phone or at the counter.</p>
          <DashboardPreview />
          <p className="text-[12px] text-muted mt-4">Shown with sample data.</p>
        </section>

        {takeawayPlans.length > 0 && <PricingSummary plans={takeawayPlans} />}

        {testimonials && testimonials.length > 0 && <Testimonials items={testimonials} />}

        <div className="max-w-3xl w-full mx-auto">
          <Faq title="Questions from owners" items={FAQS} id="owner-faq" />
        </div>

        <section className="bg-brand-deep hero-pattern text-white rounded-[2rem] px-8 py-12 md:px-14 md:py-14 flex flex-col md:flex-row items-start md:items-center gap-6">
          <div className="flex-1">
            <h2 className="font-display text-2xl md:text-[32px] font-extrabold tracking-tight">Ready for more direct orders?</h2>
            <p className="text-[15px] text-leaf-soft/85 mt-2">It takes a few minutes, and the Free plan is free for good.</p>
          </div>
          <Link href={CLAIM} className="btn-sun text-[15px] font-extrabold px-7 py-3.5 rounded-full whitespace-nowrap">
            Claim your takeaway – free
          </Link>
        </section>

        {SUPPLIERS_ENABLED && (
          <section className="grid md:grid-cols-2 gap-4 -mt-6">
            <Link href="/business/suppliers" className="group border border-line rounded-3xl p-7 hover:border-primary hover:shadow-lg transition-all">
              <TruckIcon className="w-7 h-7 text-primary" />
              <div className="font-display text-xl font-extrabold mt-4 flex items-center gap-2">
                Supplier marketplace <ArrowRightIcon className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" />
              </div>
              <p className="text-[14px] text-muted mt-1.5">Packaging, EPOS, ingredients and services for your takeaway. Request quotes direct.</p>
            </Link>
            <Link href="/business/suppliers/join" className="group border border-line rounded-3xl p-7 hover:border-primary hover:shadow-lg transition-all">
              <PricingIcon className="w-7 h-7 text-primary" />
              <div className="font-display text-xl font-extrabold mt-4 flex items-center gap-2">
                Are you a supplier? <ArrowRightIcon className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" />
              </div>
              <p className="text-[14px] text-muted mt-1.5">List your business free and reach takeaway owners across the UK.</p>
            </Link>
          </section>
        )}

        <p className="text-sm text-muted text-center">
          Already on TruOffers?{' '}
          <Link href="/business/login" className="font-bold text-primary">
            Business login →
          </Link>
        </p>
      </div>
    </div>
  );
}
