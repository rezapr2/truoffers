/**
 * The HTML of every page made on request starts with this, before the page itself. So it has a name for screen readers
 * but no text, or "Loading…" would be the first thing a crawler that runs no script reads on the page.
 */
export default function Loading() {
  return (
    <div role="status" aria-label="Loading" className="py-32 flex justify-center">
      <div className="w-10 h-10 border-[3px] border-line border-t-primary rounded-full animate-spin" />
    </div>
  );
}
