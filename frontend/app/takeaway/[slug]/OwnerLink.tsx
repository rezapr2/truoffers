import Link from 'next/link';
import type { Business } from '@/lib/types';

/**
 * The owner's way in, kept small at the very bottom of the profile: customers come for the food, so claiming is never
 * shown on cards or above the offers. A claim in review says so; a verified takeaway shows nothing.
 */
export default function OwnerLink({ business }: { business: Pick<Business, '_id' | 'name' | 'verificationLevel'> }) {
  const level = business.verificationLevel ?? 0;
  if (level >= 2) return null;
  return (
    <p className="mt-12 pt-6 border-t border-line text-center text-[13px] font-semibold text-muted">
      {level === 1 ? (
        'A claim for this business is being reviewed.'
      ) : (
        <Link
          href={`/claim-your-business?business=${business._id}&name=${encodeURIComponent(business.name)}`}
          className="underline underline-offset-2 hover:text-primary"
        >
          Is this your business?
        </Link>
      )}
    </p>
  );
}
