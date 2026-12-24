import CuisineArt from '@/components/CuisineArt';
import { ClockIcon, PinIcon } from '@/components/icons';
import type { Category, PromotionProduct } from '@/lib/types';

interface Example {
  /** The owner's own offer, as it would show */
  label: string;
  businessName: string;
  area: string;
  cuisine?: Pick<Category, 'slug' | 'name'>;
}

/** Placements the site shows today. Anything else (the Homepage spot) has no picture: there'd be nothing to point at. */
const PICTURED: PromotionProduct['key'][] = ['top_of_search', 'category_feature', 'flash_deal'];

const bar = 'rounded-full bg-line';

/** Someone else's offer: only its shape. */
function Other({ flash = false }: { flash?: boolean }) {
  return (
    <div className={`rounded-lg bg-card border border-line p-1.5 flex items-center gap-1.5 ${flash ? 'w-[62%] flex-none' : ''}`}>
      <div className={`rounded-md bg-surface flex-none ${flash ? 'w-6 h-6' : 'w-9 h-8'}`} />
      <div className="flex-1 flex flex-col gap-1">
        <div className={`${bar} h-1.5 w-3/5`} />
        <div className={`${bar} h-1 w-4/5`} />
      </div>
    </div>
  );
}

/** The owner's offer, in the spot they'd be paying for. */
function Yours({ label, businessName, flash = false }: { label: string; businessName: string; flash?: boolean }) {
  return (
    <div className={`relative rounded-lg bg-card border-2 border-primary p-1.5 shadow-sm ${flash ? 'w-[78%] flex-none' : ''}`}>
      <span className="absolute -top-2.5 right-1.5 rounded-full bg-sun text-[#43310A] text-[9px] leading-none font-extrabold px-1.5 py-[3px]">Your offer</span>
      <div className="font-display text-[13px] leading-tight font-extrabold text-primary truncate">{label}</div>
      <div className="text-[9.5px] leading-tight font-bold truncate">{businessName}</div>
      <div className="mt-1 flex items-center justify-between gap-1 text-[8.5px] leading-none font-extrabold">
        <span className="uppercase tracking-wide text-muted">Promoted</span>
        {flash && (
          <span className="inline-flex items-center gap-0.5 text-danger">
            <ClockIcon className="w-2.5 h-2.5" />
            2h 15m
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Where a promotion shows: the offers page drawn small, as on a phone, with the owner's own offer in its spot. The
 * page is the same in every picture (place, cuisines, flash deals, results), so they can be compared at a glance.
 * Drawn rather than a screenshot, so it follows the theme and never shows another takeaway. Keep it in step with
 * app/offers/page.tsx.
 */
export default function PlacementPreview({ placement, example, className = '' }: { placement: PromotionProduct['key']; example: Example; className?: string }) {
  if (!PICTURED.includes(placement)) return null;
  const { label, businessName, area, cuisine } = example;
  const yours = <Yours label={label} businessName={businessName} flash={placement === 'flash_deal'} />;
  const byCuisine = placement === 'category_feature';
  return (
    // The words beside it say the same, for anyone who can't see it
    <div aria-hidden="true" className={`rounded-2xl border-4 border-ink/80 dark:border-line bg-page overflow-hidden select-none ${className}`}>
      <div className="h-[13.5rem] p-2 flex flex-col gap-2 overflow-hidden text-ink">
        <div
          className={`self-start max-w-full inline-flex items-center gap-1 rounded-full border bg-card px-2 py-1 text-[9.5px] leading-none font-extrabold ${placement === 'top_of_search' ? 'border-primary text-primary' : 'border-line text-muted'}`}
        >
          <PinIcon className="w-2.5 h-2.5 flex-none" />
          <span className="truncate">{area}</span>
        </div>
        <div className="flex gap-1 text-[9px] leading-none font-bold">
          <span className={`rounded-full border px-1.5 py-1 ${byCuisine ? 'bg-card border-line text-muted' : 'bg-tint-blue border-transparent text-primary'}`}>All</span>
          <span
            className={`min-w-0 inline-flex items-center gap-1 rounded-full border px-1.5 py-1 ${byCuisine ? 'bg-tint-blue border-primary text-primary font-extrabold' : 'bg-card border-line text-muted'}`}
          >
            {cuisine && <CuisineArt slug={cuisine.slug} name={cuisine.name} className="w-3 h-3 -my-1 flex-none" />}
            <span className="truncate">{cuisine?.name ?? 'Your cuisine'}</span>
          </span>
          <span className={`${bar} w-8 h-auto`} />
        </div>
        <div className="flex flex-col gap-1.5">
          <div className="text-[9.5px] leading-none font-extrabold">Flash deals</div>
          <div className={`flex gap-1.5 ${placement === 'flash_deal' ? 'pt-1' : ''}`}>
            {placement === 'flash_deal' && yours}
            <Other flash />
            {placement !== 'flash_deal' && <Other flash />}
          </div>
        </div>
        <div className={`flex flex-col gap-1.5 ${placement === 'flash_deal' ? '' : 'pt-1'}`}>
          {placement !== 'flash_deal' && yours}
          <Other />
          <Other />
          <Other />
        </div>
      </div>
    </div>
  );
}
