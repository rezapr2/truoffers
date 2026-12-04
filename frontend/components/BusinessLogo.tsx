import { responsiveImage } from '@/lib/images';
import type { Business } from '@/lib/types';

const SIZES = { sm: 'w-9 h-9 text-[14px]', md: 'w-12 h-12 text-lg', lg: 'w-16 h-16 text-2xl', xl: 'w-24 h-24 md:w-28 md:h-28 text-4xl ring-4' };

/** The takeaway's logo in a round badge, or its first letter when it has none. */
export default function BusinessLogo({ business, size = 'md', className = '' }: { business: Partial<Business>; size?: keyof typeof SIZES; className?: string }) {
  return (
    <span
      className={`${SIZES[size]} rounded-full bg-sun-soft ring-[3px] ring-card shadow-sm flex items-center justify-center flex-none overflow-hidden font-display font-extrabold text-brand-deep ${className}`}
    >
      {business.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img {...responsiveImage(business.logoUrl, size === 'xl' ? '112px' : '64px', 320)} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover bg-card" />
      ) : (
        <span aria-hidden="true">{business.name?.charAt(0) ?? '?'}</span>
      )}
    </span>
  );
}
