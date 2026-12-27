import Link from 'next/link';

/** Numbered links under a list of takeaways; nothing when it fits on one page. */
export default function PageLinks({ page, pages, href }: { page: number; pages: number; href: (page: number) => string }) {
  if (pages <= 1) return null;
  return (
    <nav aria-label="Pages" className="flex gap-2 justify-center flex-wrap pt-10">
      {Array.from({ length: pages }, (_, i) => (
        <Link
          key={i}
          href={href(i + 1)}
          aria-current={page === i + 1 ? 'page' : undefined}
          className={`w-10 h-10 flex items-center justify-center rounded-full font-bold text-sm ${
            page === i + 1 ? 'bg-tint-blue text-primary' : 'bg-card border border-line'
          }`}
        >
          {i + 1}
        </Link>
      ))}
    </nav>
  );
}
