import Link from 'next/link';
import { serverApi } from '@/lib/server-api';
import { serverLocation } from '@/lib/server-location';
import type { Category } from '@/lib/types';
import PageHero from '@/components/PageHero';
import LocationNote from '@/components/LocationNote';
import CuisineArt from '@/components/CuisineArt';

export const metadata = {
  title: 'Browse takeaway offers by cuisine',
  description: 'Pizza, Indian, Chinese, fish & chips and more — find live takeaway offers by cuisine.',
  alternates: { canonical: '/categories' },
};

// Not in the main nav (cuisines are browsed with the Offers page's filters); kept as a landing page for search engines.
export default async function CategoriesPage() {
  // Counted where the Offers page will look: near the visitor's saved location, or everywhere
  const location = await serverLocation();
  const categories =
    (await serverApi<Category[]>(`/categories?liveOffers=true${location ? `&near=${encodeURIComponent(location.near)}` : ''}`)) || [];

  return (
    <div>
      <PageHero title="Browse by cuisine" subtitle="Every category links straight to the live offers near you.">
        <LocationNote
          withLocation="Showing offers near {label}. Change it with the location button at the top."
          withoutLocation="Set your location at the top to see offers near you."
        />
      </PageHero>
      <div className="mx-auto max-w-7xl px-5 md:px-10 py-10 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        {categories.map((cat) => {
          const live = cat.liveOfferCount ?? 0;
          return (
            <Link
              key={cat._id}
              href={`/offers?category=${cat.slug}`}
              className="bg-card border border-line rounded-3xl p-7 text-center hover:shadow-lg hover:-translate-y-0.5 transition-all"
            >
              <span className="w-20 h-20 mx-auto mb-3 rounded-full bg-sun-soft flex items-center justify-center">
                <CuisineArt slug={cat.slug} name={cat.name} className="w-14 h-14" />
              </span>
              <div className="font-display text-lg font-extrabold">{cat.name}</div>
              <div className={`text-[13px] font-bold mt-1 ${live > 0 ? 'text-primary' : 'text-muted'}`}>
                {live > 0 ? `${live} live offer${live === 1 ? '' : 's'}` : 'No live offers yet'}
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
