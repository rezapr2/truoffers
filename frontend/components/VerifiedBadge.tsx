type Level = number | undefined | null;

/**
 * Spec "Badge rules": every takeaway shows exactly one status, "✓ TruOffers verified" or "Not verified". Level 3
 * adds the hygiene rating. Badges belong to the takeaway, never to an offer.
 */
export default function VerifiedBadge({
  level,
  hygiene,
  className = '',
  quiet = false,
}: {
  level: Level;
  hygiene?: string;
  className?: string;
  /** Leave "Not verified" out (dense lists) */
  quiet?: boolean;
}) {
  if ((level ?? 0) >= 2) {
    return (
      <span className={`inline-flex items-center gap-1 text-verified font-bold whitespace-nowrap ${className}`} title="Ownership checked by the TruOffers team">
        <span aria-hidden="true">✓</span> TruOffers verified
        {(level ?? 0) >= 3 && hygiene ? <span className="font-semibold"> · Hygiene {hygiene}</span> : null}
      </span>
    );
  }
  if (quiet) return null;
  return <span className={`text-muted font-semibold whitespace-nowrap ${className}`}>Not verified</span>;
}

/** "Foodbell partner" is its own optional tag, set by admins; it never stands in for verification. */
export function FoodbellTag({ show, className = '' }: { show?: boolean; className?: string }) {
  if (!show) return null;
  return (
    <span className={`inline-flex items-center text-[11px] font-extrabold uppercase tracking-wide text-[#7a5408] bg-sun-soft px-2 py-0.5 rounded-full whitespace-nowrap ${className}`}>
      Foodbell partner
    </span>
  );
}
