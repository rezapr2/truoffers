import Link from 'next/link';

/** No such takeaway, or one that is no longer listed. */
export default function TakeawayNotFound() {
  return (
    <div className="mx-auto max-w-3xl px-5 py-20 text-center">
      <h1 className="font-display text-3xl font-extrabold mb-3">Business not found</h1>
      <Link href="/takeaways" className="text-primary font-bold">Browse the directory →</Link>
    </div>
  );
}
