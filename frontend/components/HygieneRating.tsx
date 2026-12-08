import type { Business } from '@/lib/types';

interface Badge {
  src: string;
  alt: string;
  width: number;
  height: number;
}

// The agency's own words for each rating
const MEANING = ['Urgent improvement necessary', 'Major improvement necessary', 'Improvement necessary', 'Generally satisfactory', 'Good', 'Very good'];

// The official badge files (public/hygiene) are trademarks of the Food Standards Agency and Food Standards
// Scotland: they may be shown as they are, at a readable size, but never restyled.
function officialBadge({ fhrsRating: rating, fhrsScheme: scheme }: Business): Badge | null {
  if (scheme === 'fhis') {
    const size = { width: 126, height: 64 };
    if (rating === 'Pass') return { ...size, src: '/hygiene/fhis-pass.png', alt: 'Food Hygiene Information Scheme: Pass' };
    if (rating === 'ImprovementRequired') return { ...size, src: '/hygiene/fhis-improvement-required.jpg', alt: 'Food Hygiene Information Scheme: Improvement required' };
    return null;
  }
  if (!scheme || !rating || !/^[0-5]$/.test(rating)) return null;
  const alt = `Food hygiene rating: ${rating} out of 5, ${MEANING[Number(rating)]}`;
  return scheme === 'fhrs_wales'
    ? { src: `/hygiene/fhrs-wales-${rating}.svg`, alt, width: 240, height: 78 }
    : { src: `/hygiene/fhrs-${rating}.svg`, alt, width: 240, height: 57 };
}

/**
 * The takeaway's food hygiene rating: the official badge with the inspection date, or "Not yet rated" while an
 * inspection is awaited. Nothing when the takeaway is exempt or isn't matched to the register.
 */
export default function HygieneRating({ business, className = '' }: { business: Business; className?: string }) {
  if (!business.fhrsId) return null;
  const badge = officialBadge(business);
  const awaiting = business.fhrsScheme && (business.fhrsRating === 'AwaitingInspection' || business.fhrsRating === 'AwaitingPublication');
  if (!badge && !awaiting) return null;

  const link = (
    <a href={`https://ratings.food.gov.uk/business/${business.fhrsId}`} target="_blank" rel="noopener noreferrer" className="text-primary font-bold hover:underline">
      {business.fhrsScheme === 'fhis' ? 'Check the result' : 'Check the rating'}
      <span className="sr-only"> on food.gov.uk (opens in a new tab)</span>
    </a>
  );
  if (!badge) {
    return (
      <p className={`text-[13px] font-semibold text-muted ${className}`}>
        Food hygiene: <span className="font-bold text-ink-soft">Not yet rated</span> · {link}
      </p>
    );
  }
  return (
    <div className={`flex items-center gap-x-4 gap-y-2 flex-wrap ${className}`}>
      {/* White in dark mode too: the badges' black edges would vanish into the card */}
      <span className="bg-[#fff] rounded-lg dark:p-1.5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={badge.src} alt={badge.alt} width={badge.width} height={badge.height} className="block max-w-full" />
      </span>
      <div className="text-[13px] font-semibold text-muted leading-relaxed">
        {business.fhrsRatingDate && (
          <div>
            Inspected{' '}
            <time dateTime={business.fhrsRatingDate.slice(0, 10)}>
              {new Date(business.fhrsRatingDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}
            </time>
          </div>
        )}
        {link}
      </div>
    </div>
  );
}
