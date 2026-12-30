import type { AddonFile, AddonOrderStatus, DraftDish, OrderMessage, OwnerSent, PageDraft } from '@/lib/addons';
import type { Business, Offer } from '@/lib/types';

/** Everything on the team's screen for one setup (GET /admin/addons/orders/:id/setup). */
export interface Work {
  order: {
    _id: string;
    name: string;
    status: AddonOrderStatus;
    price: number;
    test?: boolean;
    ownerSent?: OwnerSent;
    ownerSentAt?: string;
    ownerApprovedAt?: string;
    readyAt?: string;
    posterSentAt?: string;
    brief?: string;
    contactPhone?: string;
    offersWanted?: string;
    menuUrl?: string;
    deliveryAddress?: string;
    staffNote?: string;
    createdAt: string;
    messages: OrderMessage[];
  };
  business: Pick<Business, '_id' | 'name' | 'slug' | 'town' | 'address' | 'postcode' | 'phone' | 'website' | 'orderUrl' | 'description' | 'openingHours' | 'logoUrl' | 'coverUrl' | 'photos' | 'menuPdfUrl'>;
  files: AddonFile[];
  draft: PageDraft;
  offers: Offer[];
  /** `room`: how many more offers can be live. Null: as many as they like */
  plan: { name: string; maxPhotos: number; room: number | null };
  /** `foodbell`: the menu customers see comes from the takeaway's Foodbell site */
  menu: { dishes: number; foodbell: boolean };
}

/** A dish being typed. */
export interface DishRow {
  key: number;
  _id?: string;
  section: string;
  name: string;
  description: string;
  price: string;
}

export interface PageForm {
  description: string;
  openingHours: Record<string, string>;
  logoUrl: string;
  coverUrl: string;
  photos: string[];
  menuPdfUrl: string;
  dishes: DishRow[];
}

let rows = 0;
export const dishRow = (dish: Partial<Omit<DraftDish, 'price'>> & { price?: number } = {}): DishRow => ({
  key: ++rows,
  _id: dish._id,
  section: dish.section ?? '',
  name: dish.name ?? '',
  description: dish.description ?? '',
  price: dish.price === undefined ? '' : String(dish.price),
});

/** The page as it will be: the draft on top of what is there now. */
export function formOf({ business, draft }: Work): PageForm {
  return {
    description: draft.description ?? business.description ?? '',
    openingHours: { ...(draft.openingHours ?? business.openingHours) },
    logoUrl: draft.logoUrl ?? business.logoUrl ?? '',
    coverUrl: draft.coverUrl ?? business.coverUrl ?? '',
    photos: draft.photos ?? business.photos,
    menuPdfUrl: draft.menuPdfUrl ?? business.menuPdfUrl ?? '',
    dishes: (draft.menu ?? []).map(dishRow),
  };
}

const typed = (dish: DishRow) => [dish.name, dish.description, dish.price].some((text) => text.trim());

/** What to send: only what is different from the page. Fails with what to put right first. */
export function draftOf(form: PageForm, business: Work['business']): PageDraft {
  const changed = <K extends 'logoUrl' | 'coverUrl' | 'menuPdfUrl'>(key: K) => (form[key] && form[key] !== business[key] ? form[key] : undefined);
  return {
    description: form.description,
    openingHours: form.openingHours,
    logoUrl: changed('logoUrl'),
    coverUrl: changed('coverUrl'),
    menuPdfUrl: changed('menuPdfUrl'),
    photos: form.photos,
    menu: form.dishes.filter(typed).map((dish) => {
      const name = dish.name.trim();
      const price = Number(dish.price);
      if (!name) throw new Error(`A dish at £${dish.price || '0'} has no name`);
      if (!dish.price.trim() || !(price >= 0)) throw new Error(`${name} needs a price`);
      return { _id: dish._id, section: dish.section.trim() || 'Menu', name, description: dish.description.trim() || undefined, price: Math.round(price * 100) / 100 };
    }),
  };
}
