import Link from 'next/link';
import { serverApi } from '@/lib/server-api';
import type { Supplier } from '@/lib/types';
import SupplierBadge from '@/components/SupplierBadge';
import SupplierLogo from '@/components/SupplierLogo';
import { SUPPLIER_CATEGORY_LABELS } from '@/lib/suppliers';

export const metadata = {
  title: { absolute: 'Supplier marketplace for takeaways | TruOffers for Business' },
  description: 'Packaging, EPOS, ingredients, recruitment and delivery partners for UK takeaways. Request quotes direct.',
  alternates: { canonical: '/business/suppliers' },
};

/** The supplier marketplace, for takeaway owners: part of the For business area and linked from the dashboard. */
export default async function SuppliersPage({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  const { category } = await searchParams;
  // Categories come from the full list so the chips stay put while one is selected
  const all = (await serverApi<Supplier[]>('/suppliers')) || [];
  const suppliers = category ? all.filter((s) => s.category === category) : all;
  const allCategories = [...new Set(all.map((s) => s.category))];

  const chip = (active: boolean) =>
    `text-sm font-bold px-4 py-2.5 rounded-full ${active ? 'bg-tint-blue text-primary' : 'bg-card border border-line hover:border-primary'}`;

  return (
    <div className="mx-auto max-w-7xl px-5 md:px-10 py-10">
      <div className="text-[12px] font-extrabold uppercase tracking-wider text-primary mb-3">For takeaway owners</div>
      <h1 className="font-display text-3xl md:text-4xl font-extrabold tracking-tight mb-2">Supplier marketplace</h1>
      <p className="text-muted font-semibold mb-8 max-w-2xl">
        Trusted partners for your takeaway: packaging, EPOS, ingredients and more. Request quotes directly from supplier
        pages.
      </p>

      <div className="flex gap-2 flex-wrap mb-8">
        <Link href="/business/suppliers" className={chip(!category)}>
          All
        </Link>
        {allCategories.map((c) => (
          <Link key={c} href={`/business/suppliers?category=${encodeURIComponent(c)}`} className={`${chip(category === c)} capitalize`}>
            {SUPPLIER_CATEGORY_LABELS[c] || c}
          </Link>
        ))}
      </div>

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {suppliers.map((s) => (
          <Link
            key={s._id}
            href={`/business/suppliers/${s.slug}`}
            className="bg-card border border-line rounded-3xl p-7 hover:shadow-lg hover:border-primary/40 transition-all flex flex-col"
          >
            <div className="flex items-start gap-4 mb-3">
              <SupplierLogo supplier={s} />
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="font-display text-lg font-extrabold">{s.name}</h2>
                  <SupplierBadge status={s.verificationStatus} className="text-[12px]" />
                  {s.featured && (
                    <span className="text-[11px] font-extrabold uppercase bg-primary text-cream px-2.5 py-0.5 rounded-full">Featured</span>
                  )}
                </div>
                <div className="text-[13px] font-bold text-muted capitalize mt-0.5">
                  {SUPPLIER_CATEGORY_LABELS[s.category] || s.category} · {s.serviceArea}
                </div>
              </div>
            </div>
            <p className="text-sm font-semibold text-ink-soft leading-relaxed line-clamp-3">{s.description}</p>
            <span className="mt-auto pt-4 text-sm font-bold text-primary">Request a quote →</span>
          </Link>
        ))}
      </div>
      {suppliers.length === 0 && (
        <div className="bg-surface rounded-3xl p-10 text-center text-muted font-semibold">No suppliers listed here yet.</div>
      )}

      <div className="mt-14 bg-brand-deep text-white rounded-3xl px-8 py-10 md:px-12 flex flex-col md:flex-row items-start md:items-center gap-6">
        <div className="flex-1">
          <h2 className="font-display text-2xl font-extrabold mb-2">Are you a supplier?</h2>
          <p className="text-[15px] text-leaf-soft/85">Reach independent takeaways actively looking for partners.</p>
        </div>
        <Link href="/business/suppliers/join" className="btn-sun font-extrabold px-7 py-3.5 rounded-full whitespace-nowrap">
          List your business
        </Link>
      </div>
    </div>
  );
}
