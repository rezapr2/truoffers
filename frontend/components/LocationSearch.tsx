'use client';

import { useState } from 'react';
import Link from 'next/link';
import { offersHrefFor, placeName, useSavedLocation, type SavedLocation } from '@/lib/location';
import { PinIcon } from './icons';
import SearchBox from './SearchBox';

type SearchBoxProps = React.ComponentProps<typeof SearchBox>;

/**
 * The search on the green hero. Once we know where someone is (from their account, or a postcode they entered before)
 * it shows that place with a Change button; the search field is only there when we don't know, or they press Change.
 */
export default function LocationSearch({
  place,
  caption = 'Offers near',
  href,
  ...search
}: Omit<SearchBoxProps, 'tone' | 'autoFocus' | 'onDone' | 'cancelLabel' | 'onCancel'> & {
  /** The place to show, or null to ask for one. */
  place: string | null;
  caption?: string;
  /** Adds a "Find offers" button that goes here. */
  href?: string;
}) {
  // `closed`: the field was open and has just been put away, so the keyboard goes back to the Change button
  const [field, setField] = useState<'initial' | 'open' | 'closed'>('initial');

  if (!place) return <SearchBox key="ask" tone="dark" {...search} />;
  if (field === 'open') {
    return (
      <SearchBox
        key="change"
        tone="dark"
        {...search}
        defaultValue=""
        autoFocus
        onDone={() => setField('closed')}
        cancelLabel={`Keep ${place}`}
        onCancel={() => setField('closed')}
      />
    );
  }

  const xl = search.size === 'xl';
  const button = `btn-sun font-extrabold rounded-full cursor-pointer flex-none ${xl ? 'text-[15px] px-5 py-3.5 md:text-base md:px-8 md:py-4' : 'text-[15px] px-6 py-3'}`;
  return (
    <div
      className={`flex items-center gap-2.5 sm:gap-3 bg-card text-ink text-left rounded-full shadow-lg ${xl ? 'max-w-2xl p-1.5 pl-5 md:p-2 md:pl-6' : 'w-fit max-w-full p-1.5 pl-5'} ${
        search.align === 'center' ? 'mx-auto' : ''
      }`}
    >
      {/* Phones with both buttons: the room goes to the postcode, which must never be cut off */}
      <PinIcon className={`w-5 h-5 text-primary flex-none ${href ? 'hidden sm:block' : ''}`} />
      <div className="flex-1 min-w-0 leading-tight">
        <div className="text-[12px] font-bold text-muted truncate">{caption}</div>
        <div className={`font-extrabold sm:truncate ${xl ? 'text-base md:text-lg' : 'text-base'}`}>{place}</div>
      </div>
      <button
        type="button"
        autoFocus={field === 'closed'}
        onClick={() => setField('open')}
        aria-label={`Change location, now ${place}`}
        className={href ? 'flex-none sm:px-1 py-2 text-[14.5px] font-extrabold text-primary hover:text-primary-dark cursor-pointer' : `${button} ml-3`}
      >
        Change
      </button>
      {href && (
        <Link href={href} className={button}>
          Find offers
        </Link>
      )}
    </div>
  );
}

/** The homepage's search. `initial` is the location the server read from the cookie, so the right one shows at once. */
export function HomeSearch({ initial }: { initial: SavedLocation | null }) {
  const location = useSavedLocation() ?? initial;
  return (
    <LocationSearch
      size="xl"
      align="center"
      showLocation
      place={location && placeName(location)}
      href={location ? offersHrefFor(location) : undefined}
    />
  );
}
