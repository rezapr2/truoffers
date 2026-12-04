'use client';

import CuisineArt from '@/components/CuisineArt';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-xl px-5 py-24 text-center">
      <CuisineArt slug="pizza" className="w-20 h-20 mx-auto mb-4 -rotate-12" />
      <h1 className="font-display text-3xl font-extrabold tracking-tight mb-3">
        Something went wrong
      </h1>
      <p className="text-muted font-semibold mb-2">
        That wasn&apos;t supposed to happen. The kitchen has been notified.
      </p>
      {error.digest && (
        <p className="text-[12px] font-semibold text-muted mb-6">Error reference: {error.digest}</p>
      )}
      <button
        onClick={reset}
        className="btn-soft font-bold px-8 py-3.5 rounded-2xl cursor-pointer"
      >
        Try again
      </button>
    </div>
  );
}
