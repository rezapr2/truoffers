'use client';

import { offerTiming, timeLeft } from '@/lib/offer-display';
import type { Offer } from '@/lib/types';
import { useNow } from '@/lib/use-now';
import { ClockIcon } from './icons';

/**
 * When an offer can be used, on its card: "17:00–21:00 only · Ends Sunday". In its last 24 hours it counts down instead.
 * `countdownOnly`: nothing before then, where the card lists its days and dates itself.
 */
export default function OfferTiming({ offer, countdownOnly = false, className = '' }: { offer: Offer; countdownOnly?: boolean; className?: string }) {
  const now = useNow();
  const left = now && timeLeft(offer, now);
  const timing = countdownOnly ? left : offerTiming(offer, now ?? undefined, left);
  if (!timing) return null;
  return (
    <div className={`flex items-center gap-1.5 text-[12.5px] ${left ? 'font-extrabold text-danger' : 'font-bold text-[#8A5A0B]'} ${className}`}>
      <ClockIcon className="w-3.5 h-3.5 flex-none" />
      <span className="truncate">{timing}</span>
    </div>
  );
}
