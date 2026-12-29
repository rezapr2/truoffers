import Link from 'next/link';
import { cuisinePageWording } from '@/lib/takeaway-wording';
import { cuisineHref, type CuisinePage } from '@/lib/town-url';

/** Links to a town's cuisine pages, most takeaways first; nothing when it has none. */
export default function CuisineLinks({ title, pages, className = '' }: { title: string; pages: CuisinePage[]; className?: string }) {
  if (!pages.length) return null;
  return (
    <nav aria-label={title} className={className}>
      <h2 className="font-display text-lg font-extrabold mb-3">{title}</h2>
      <ul className="flex gap-2.5 flex-wrap">
        {pages.map((p) => (
          <li key={p.cuisine.slug}>
            <Link href={cuisineHref(p)} className="inline-block text-sm font-bold px-4 py-2.5 rounded-full bg-card border border-line hover:border-primary hover:text-primary transition-colors">
              {cuisinePageWording(p.cuisine.name, p.town.name, p).name} takeaways · {p.count}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
