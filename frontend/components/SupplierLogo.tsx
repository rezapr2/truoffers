import { assetUrl } from '@/lib/api';
import type { Supplier } from '@/lib/types';

const SIZES = { md: 'w-14 h-14 text-xl', lg: 'w-20 h-20 text-3xl' };

/** A supplier's logo on a white tile (logos are usually wordmarks, so they are contained, not cropped), or its initial. */
export default function SupplierLogo({ supplier, size = 'md' }: { supplier: Pick<Supplier, 'name' | 'logoUrl'>; size?: keyof typeof SIZES }) {
  return (
    <span className={`${SIZES[size]} rounded-2xl border border-line bg-card flex items-center justify-center flex-none overflow-hidden font-display font-extrabold text-brand-deep`}>
      {supplier.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={assetUrl(supplier.logoUrl)} alt={`${supplier.name} logo`} loading="lazy" className="w-full h-full object-contain p-1.5" />
      ) : (
        <span aria-hidden="true" className="w-full h-full bg-sun-soft flex items-center justify-center">
          {supplier.name.charAt(0)}
        </span>
      )}
    </span>
  );
}
