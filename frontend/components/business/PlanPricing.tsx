'use client';

import Link from 'next/link';
import { useState } from 'react';
import { CheckIcon } from '@/components/icons';
import { featureComparison, hasYearly, money, monthsFree, takeawayComparison, vatRate, vatSummary, withVat, yearlySavingLabel, type Cell, type Interval } from '@/lib/pricing';
import type { Plan } from '@/lib/types';

interface Props {
  plans: Plan[];
  audience: 'takeaway' | 'supplier';
  /** Where each plan's button goes. */
  ctaHref: string;
  /** Under the cards, e.g. when the plan is picked or who to contact. */
  note?: React.ReactNode;
}

function IntervalToggle({ value, onChange, saving }: { value: Interval; onChange: (v: Interval) => void; saving: string | null }) {
  return (
    <div role="radiogroup" aria-label="Billing period" className="inline-flex items-center gap-1 bg-surface border border-line rounded-full p-1">
      {(['monthly', 'annual'] as const).map((i) => (
        <button
          key={i}
          type="button"
          role="radio"
          aria-checked={value === i}
          onClick={() => onChange(i)}
          className={`text-[14px] font-extrabold px-5 py-2.5 rounded-full cursor-pointer transition-colors flex items-center gap-2 ${
            value === i ? 'bg-brand-deep text-white shadow-sm' : 'text-muted hover:text-ink'
          }`}
        >
          {i === 'monthly' ? 'Monthly' : 'Yearly'}
          {i === 'annual' && saving && (
            <span className={`text-[11px] font-extrabold px-2 py-0.5 rounded-full ${value === i ? 'bg-sun text-[#43310A]' : 'bg-sun-soft text-[#43310A]'}`}>{saving}</span>
          )}
        </button>
      ))}
    </div>
  );
}

function PriceBlock({ plan, interval }: { plan: Plan; interval: Interval }) {
  if (plan.monthlyPrice === 0) {
    return (
      <>
        <div className="font-display text-4xl font-extrabold mt-3">£0</div>
        <div className="text-[13px] font-bold text-muted mt-1">Free for good. No card needed.</div>
      </>
    );
  }
  const yearly = interval === 'annual' && plan.annualPrice > 0;
  const net = yearly ? plan.annualPrice : plan.monthlyPrice;
  const per = yearly ? '/yr' : '/mo';
  const free = monthsFree(plan);
  return (
    <>
      <div className="font-display text-4xl font-extrabold mt-3 flex items-baseline gap-1">
        {money(net)}
        <span className="text-sm font-sans text-muted font-bold">{per}</span>
        {!plan.pricesIncludeVat && <span className="text-sm font-sans text-muted font-bold">+ VAT</span>}
      </div>
      <div className="text-[12.5px] font-bold text-muted mt-1">
        {plan.pricesIncludeVat ? `Includes VAT at ${vatRate(plan)}%` : `${money(withVat(plan, net))}${per} including VAT at ${vatRate(plan)}%`}
      </div>
      {yearly ? (
        <div className="text-[12.5px] font-extrabold text-verified mt-1">
          Works out at {money(Math.round((plan.annualPrice / 12) * 100) / 100)}/mo{free > 0 ? ` · ${free} month${free === 1 ? '' : 's'} free` : ''}
        </div>
      ) : interval === 'annual' ? (
        <div className="text-[12.5px] font-bold text-muted mt-1">Monthly billing only</div>
      ) : plan.annualPrice > 0 ? (
        <div className="text-[12.5px] font-bold text-muted mt-1">
          or {money(plan.annualPrice)}/yr{free > 0 ? ` (${free} month${free === 1 ? '' : 's'} free)` : ''}
        </div>
      ) : null}
    </>
  );
}

function CellMark({ cell }: { cell: Cell }) {
  if (cell === true)
    return (
      <>
        <CheckIcon className="w-5 h-5 text-verified mx-auto" />
        <span className="sr-only">Included</span>
      </>
    );
  if (cell === false)
    return (
      <>
        <span aria-hidden="true" className="text-muted-2">—</span>
        <span className="sr-only">Not included</span>
      </>
    );
  return <span className="text-[13.5px] font-bold text-ink-soft">{cell}</span>;
}

/**
 * Plan cards with the monthly/yearly toggle, then a feature comparison table. Plans, prices, VAT and features all
 * come from Plans & pricing in the admin panel.
 */
export default function PlanPricing({ plans, audience, ctaHref, note }: Props) {
  const [interval, setInterval_] = useState<Interval>('monthly');
  const rows = audience === 'takeaway' ? takeawayComparison(plans) : featureComparison(plans);
  const vat = vatSummary(plans);

  if (!plans.length) {
    return <p className="bg-surface rounded-3xl p-8 text-center text-muted font-semibold">Plans are being updated. Please check back shortly.</p>;
  }

  return (
    <div className="flex flex-col gap-6">
      {hasYearly(plans) && (
        <div className="flex justify-center">
          <IntervalToggle value={interval} onChange={setInterval_} saving={yearlySavingLabel(plans)} />
        </div>
      )}

      <div className={`grid gap-4 md:grid-cols-2 ${plans.length >= 3 ? 'lg:grid-cols-3' : ''} ${plans.length >= 4 ? 'xl:grid-cols-4' : ''}`}>
        {plans.map((plan) => (
          <div key={plan._id} className={`relative bg-card border rounded-3xl p-7 flex flex-col ${plan.badgeText ? 'border-primary ring-2 ring-primary' : 'border-line'}`}>
            {plan.badgeText && (
              <span className="absolute -top-3 left-7 text-[11px] font-extrabold uppercase tracking-wide bg-sun text-[#43310A] px-3 py-1 rounded-full">{plan.badgeText}</span>
            )}
            <h3 className="font-display text-xl font-extrabold">{plan.name}</h3>
            {plan.bestFor && <div className="text-sm font-bold text-muted">{plan.bestFor}</div>}
            <PriceBlock plan={plan} interval={interval} />
            {plan.trialDays ? <div className="text-[12.5px] font-extrabold text-verified mt-1">{plan.trialDays}-day free trial</div> : null}
            <ul className="text-sm font-semibold text-ink-soft space-y-2 mt-6 mb-7">
              {plan.features.map((f) => (
                <li key={f} className="flex gap-2">
                  <CheckIcon className="w-4 h-4 text-verified flex-none mt-0.5" /> {f}
                </li>
              ))}
            </ul>
            <Link href={ctaHref} className={`mt-auto text-center font-extrabold py-3.5 rounded-2xl ${plan.badgeText ? 'btn-soft' : 'border border-line hover:border-primary hover:text-primary transition-colors'}`}>
              {plan.monthlyPrice === 0 ? 'Start free' : `Choose ${plan.name}`}
            </Link>
          </div>
        ))}
      </div>

      <div className="text-[13.5px] font-semibold text-muted text-center flex flex-col gap-1">
        {vat && <p className="font-bold text-ink-soft">{vat}</p>}
        {note}
      </div>

      {rows.length > 0 && (
        <section className="mt-10" aria-labelledby="compare-heading">
          <h2 id="compare-heading" className="font-display text-2xl md:text-[28px] font-extrabold tracking-tight mb-5">
            Compare plans
          </h2>
          <div className="overflow-x-auto border border-line rounded-3xl">
            <table className="w-full min-w-[640px] text-left">
              <thead>
                <tr className="bg-surface">
                  <th scope="col" className="sticky left-0 z-10 bg-surface px-5 py-4 text-[13px] font-extrabold uppercase tracking-wide text-muted">Feature</th>
                  {plans.map((p) => (
                    <th key={p._id} scope="col" className="px-4 py-4 text-center">
                      <div className="font-display font-extrabold text-[15px]">{p.name}</div>
                      <div className="text-[12.5px] font-bold text-muted">
                        {p.monthlyPrice === 0
                          ? '£0'
                          : interval === 'annual' && p.annualPrice > 0
                            ? `${money(p.annualPrice)}/yr`
                            : `${money(p.monthlyPrice)}/mo`}
                        {p.monthlyPrice > 0 && !p.pricesIncludeVat ? ' + VAT' : ''}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.label} className="border-t border-line">
                    <th scope="row" className="sticky left-0 z-10 bg-card px-5 py-3.5 text-[14px] font-bold text-ink max-w-[11rem] md:max-w-none">{row.label}</th>
                    {row.cells.map((cell, i) => (
                      <td key={plans[i]._id} className="px-4 py-3.5 text-center">
                        <CellMark cell={cell} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
