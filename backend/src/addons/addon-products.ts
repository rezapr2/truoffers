import { DEFAULT_DEALS_PER_WEEK } from '../common/local-deals';
import { AddonKey, AddonProduct } from '../schemas/addon.schema';

/**
 * What a fresh database starts with. Prices, costs and what is on sale are edited in /admin/addons after that, and the
 * alert in /admin/promotions. The alert, the post and the video stay off sale until an admin switches them on.
 */
export const DEFAULT_ADDON_PRODUCTS: AddonProduct[] = [
  {
    key: AddonKey.QUIET_DAY_ALERT,
    kind: 'alert',
    name: 'Quiet-day alert',
    description: 'Send one of your deals to TruOffers customers near you who asked for local deals, not just your followers.',
    price: 4.99,
    per: 'alert',
    minReach: 20,
    approvalRequired: true,
    perWeek: DEFAULT_DEALS_PER_WEEK,
    active: false,
    sortOrder: 0,
  },
  {
    key: AddonKey.ORDERING_WEBSITE,
    kind: 'enquiry',
    name: 'Your own ordering website',
    description: 'A Foodbell website for your takeaway, where customers order from you. Your menu and deals show on TruOffers too.',
    price: 45,
    per: 'month',
    active: true,
    sortOrder: 1,
  },
  {
    key: AddonKey.DONE_FOR_YOU,
    kind: 'service',
    name: 'Done-for-you setup',
    description: 'We add your photos, menu and first offers for you, and post a printed QR poster to your shop.',
    price: 49,
    per: 'one-off',
    active: true,
    sortOrder: 2,
  },
  // Off sale until an admin has set a delivery time and Stripe takes real payments
  {
    key: AddonKey.SOCIAL_POST,
    kind: 'service',
    name: 'Social post',
    description: 'A post about one of your offers, made from your photos and ready to share on Facebook and Instagram.',
    price: 29,
    per: 'one-off',
    testBusinessIds: [],
    active: false,
    sortOrder: 3,
  },
  {
    key: AddonKey.PROMO_VIDEO,
    kind: 'service',
    name: 'Short promo video',
    description: 'A short video of your food and your offer, made from your photos and ready to share on TikTok, Instagram and Facebook.',
    price: 79,
    per: 'one-off',
    testBusinessIds: [],
    active: false,
    sortOrder: 4,
  },
];

/** What the post and the video were called, and described as, before they had their own order form (December 2026). */
export const FIRST_CONTENT_WORDING: Partial<Record<AddonKey, { name: string; description: string }>> = {
  [AddonKey.SOCIAL_POST]: { name: 'Social media post', description: 'A post about your takeaway or one of your deals, ready to share on Facebook and Instagram.' },
  [AddonKey.PROMO_VIDEO]: { name: 'Promo video', description: 'A short video of your food and your deal, ready to share on TikTok, Instagram and Facebook.' },
};
