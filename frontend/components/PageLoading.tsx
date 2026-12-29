/**
 * Each section's loading.tsx. The HTML of a page made on request starts with this, before the page itself. So it has a
 * name for screen readers but no text, or "Loading…" would be the first thing a crawler that runs no script reads.
 *
 * The page then comes after the footer, hidden until a script moves it into place, so such a crawler finds no H1 where
 * the page should be. Town and cuisine pages (app/takeaways/[town]) are there to be found, so they have no loading.tsx:
 * don't add one in app/ or app/takeaways/, which would cover them too.
 */
export default function PageLoading() {
  return (
    <div role="status" aria-label="Loading" className="py-32 flex justify-center">
      <div className="w-10 h-10 border-[3px] border-line border-t-primary rounded-full animate-spin" />
    </div>
  );
}
