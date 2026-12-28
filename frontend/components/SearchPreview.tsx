import { offerDescription, offerTitle, type OfferedBy, type WordedOffer } from '@/lib/offer-wording';

/** The title and description search engines get for an offer: written from its fields, so it changes as they do. */
export default function SearchPreview({ offer, business, note, className = '' }: { offer: WordedOffer; business: OfferedBy; note?: string; className?: string }) {
  return (
    <section aria-label="In search results" className={`bg-surface rounded-2xl px-4 py-3.5 ${className}`}>
      <div className="text-[12px] font-extrabold uppercase tracking-wide text-muted">In search results</div>
      <div aria-live="polite">
        <div className="mt-1 text-[17px] font-bold leading-snug text-primary wrap-anywhere">{offerTitle(offer, business)} | TruOffers</div>
        <p className="mt-1 text-[13px] text-ink-soft wrap-anywhere">{offerDescription(offer, business)}</p>
      </div>
      {note && <p className="mt-1.5 text-[12.5px] text-muted">{note}</p>}
    </section>
  );
}
