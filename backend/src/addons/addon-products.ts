import { DEFAULT_DEALS_PER_WEEK } from '../common/local-deals';
import { AddonKey, AddonProduct } from '../schemas/addon.schema';

/**
 * What a fresh database starts with. Prices, costs and what is on sale are edited in /admin/addons after that, and the
 * alert in /admin/promotions, where it stays off sale until an admin switches it on.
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
  {
    key: AddonKey.SOCIAL_POST,
    kind: 'service',
    name: 'Social media post',
    description: 'A post about your takeaway or one of your deals, ready to share on Facebook and Instagram.',
    price: 29,
    per: 'one-off',
    active: true,
    sortOrder: 3,
  },
  {
    key: AddonKey.PROMO_VIDEO,
    kind: 'service',
    name: 'Promo video',
    description: 'A short video of your food and your deal, ready to share on TikTok, Instagram and Facebook.',
    price: 79,
    per: 'one-off',
    active: true,
    sortOrder: 4,
  },
];
