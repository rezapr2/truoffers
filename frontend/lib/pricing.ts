import type { Plan } from './types';

export type Interval = 'monthly' | 'annual';

export const money = (n: number) => `£${Number.isInteger(n) ? n : n.toFixed(2)}`;

const round2 = (n: number) => Math.round(n * 100) / 100;

export const vatRate = (plan: Plan) => plan.vatRatePercent ?? 20;

/** The price a customer pays with VAT, whichever way the admin panel lists prices. */
export const withVat = (plan: Plan, net: number) => (plan.pricesIncludeVat ? net : round2(net * (1 + vatRate(plan) / 100)));

/** Whole months saved by paying yearly, e.g. 2 for £19.99/mo against £199/yr. */
export function monthsFree(plan: Plan) {
  if (plan.monthlyPrice <= 0 || plan.annualPrice <= 0) return 0;
  return Math.max(0, Math.round((plan.monthlyPrice * 12 - plan.annualPrice) / plan.monthlyPrice));
}

/** "2 months free" for the yearly toggle: the saving shared by the paid plans, or the best one ("up to"). */
export function yearlySavingLabel(plans: Plan[]) {
  const saved = plans.map(monthsFree).filter((m) => m > 0);
  if (!saved.length) return null;
  const best = Math.max(...saved);
  const label = `${best} month${best === 1 ? '' : 's'} free`;
  return saved.every((m) => m === best) ? label : `up to ${label}`;
}

/** Plans with a yearly price are the only ones the yearly toggle changes. */
export const hasYearly = (plans: Plan[]) => plans.some((p) => p.annualPrice > 0);

export function vatSummary(plans: Plan[]) {
  const paid = plans.find((p) => p.monthlyPrice > 0);
  if (!paid) return null;
  return paid.pricesIncludeVat
    ? `Prices include VAT at ${vatRate(paid)}%.`
    : `Prices are shown before VAT. VAT at ${vatRate(paid)}% is added at checkout and shown on every invoice.`;
}

export type Cell = boolean | string;
export interface ComparisonRow {
  label: string;
  cells: Cell[];
}

const count = (n: number, unlimited = 'Unlimited') => (n < 0 ? unlimited : String(n));

const ANALYTICS: Record<Plan['flags']['analytics'], string> = {
  views: 'Views',
  full: 'Per offer, per day',
  full_report: 'Per offer, per day + monthly report',
};

/**
 * Takeaway plans compared on what the plan actually switches on (limits and flags from Plans & pricing), so the
 * table cannot drift from what the dashboard enforces.
 */
export function takeawayComparison(plans: Plan[]): ComparisonRow[] {
  const rows: ComparisonRow[] = [
    { label: '0% commission on orders', cells: plans.map(() => true) },
    { label: 'Claim your listing and profile', cells: plans.map(() => true) },
    { label: 'Live offers at once', cells: plans.map((p) => count(p.limits.maxLiveOffers)) },
    { label: 'Photos', cells: plans.map((p) => count(p.limits.maxPhotos)) },
    { label: 'Branches', cells: plans.map((p) => count(p.limits.maxBranches)) },
    { label: 'Offers go live without waiting (once verified)', cells: plans.map((p) => (p.autoApprove ? true : 'Checked by our team')) },
    { label: 'Scheduled offers', cells: plans.map((p) => p.flags.scheduledOffers) },
    { label: 'Coupon codes', cells: plans.map((p) => p.flags.couponCodes) },
    { label: 'Insights', cells: plans.map((p) => ANALYTICS[p.flags.analytics] ?? 'Views') },
    { label: 'Ranking boost in search', cells: plans.map((p) => (p.flags.rankingBoost >= 2 ? 'Higher' : p.flags.rankingBoost === 1 ? true : false)) },
    {
      label: 'Free Top-of-search week',
      cells: plans.map((p) => (p.flags.freeTopOfSearchWeeksPerMonth > 0 ? `${p.flags.freeTopOfSearchWeeksPerMonth} a month` : false)),
    },
    { label: 'QR poster for the shop', cells: plans.map((p) => p.flags.qrCodes) },
    { label: 'Priority support', cells: plans.map((p) => p.flags.prioritySupport) },
  ];
  // A row where every plan is the same says nothing on a comparison, apart from the headline promises above it
  return rows.filter((r, i) => i < 2 || new Set(r.cells.map(String)).size > 1);
}

/**
 * Plans described only by their feature lists (supplier plans): one row per feature, ticked where the plan lists
 * it or includes a plan that does ("Everything in Pro").
 */
export function featureComparison(plans: Plan[]): ComparisonRow[] {
  const own = (p: Plan) => p.features.filter((f) => !/^everything in /i.test(f));
  const included = new Map<string, Set<string>>();
  const resolve = (p: Plan, seen = new Set<string>()): Set<string> => {
    if (included.has(p.key)) return included.get(p.key)!;
    seen.add(p.key);
    const set = new Set(own(p));
    for (const f of p.features) {
      const name = f.match(/^everything in (.+)$/i)?.[1]?.trim().toLowerCase();
      const base = name && plans.find((q) => q.name.toLowerCase() === name && !seen.has(q.key));
      if (base) resolve(base, seen).forEach((x) => set.add(x));
    }
    included.set(p.key, set);
    return set;
  };
  const features = [...new Set(plans.flatMap(own))];
  return features.map((label) => ({ label, cells: plans.map((p) => resolve(p).has(label)) }));
}
