import type { Business, Offer } from './types';

/*
 * An offer's title and description, written from its fields: "15% Off Over £20 at Me 2 You Pizza, Rednal" and "Get 15%
 * off orders over £20 at Me 2 You Pizza in Rednal. Collection and delivery. Order direct." Search results, the offer's
 * page and the preview in the offer form all use these, so nobody writes them by hand. A part without data is left out,
 * never guessed. The takeaway's own words are kept beside it (`originalText`) and shown on the offer's page.
 *
 * Imports only types, so `npm test` can run it as it is.
 */

export type WordedOffer = Pick<Offer, 'discountType' | 'value' | 'minOrder'> &
  Partial<
    Pick<
      Offer,
      | 'valueUnit'
      | 'upTo'
      | 'maxDiscount'
      | 'item'
      | 'requiredSpend'
      | 'promotionalPrice'
      | 'orderTypes'
      | 'collection'
      | 'delivery'
      | 'eligibleWeekdays'
      | 'dailyStartTime'
      | 'dailyEndTime'
      | 'endsAt'
      | 'newCustomersOnly'
    >
  >;

// The offer's takeaway, when the API sent it
export type OfferedBy = Pick<Business, 'name' | 'town'> | null;
const UNNAMED = { name: 'a local takeaway' };

/**
 * "Apna Pizza, Birmingham", or "Apna Pizza in Birmingham" within a sentence; the name alone when there is no town, or
 * when it already says it ("Pizza Hub Birmingham").
 */
export function takeawayPlace({ name, town }: Pick<Business, 'name' | 'town'>, joiner: ', ' | ' in ' = ', '): string {
  const place = town?.trim();
  return place && !name.toLowerCase().includes(place.toLowerCase()) ? `${name.trim()}${joiner}${place}` : name.trim();
}

/**
 * What the deal costs, when it has a price: a £12.99 meal deal. The import robot, the offer editor and the admin
 * panel keep it in promotionalPrice; a meal deal saved before then has it as its value.
 */
export function offerPrice(offer: Pick<Offer, 'promotionalPrice' | 'discountType' | 'value'>): number | undefined {
  if (offer.promotionalPrice && offer.promotionalPrice > 0) return offer.promotionalPrice;
  return offer.discountType === 'meal_deal' && offer.value > 0 ? offer.value : undefined;
}

/** "Up to 30% off" isn't "30% off". The API reads titles the same way (common/offer-item.ts). */
export const saysUpTo = (title: string) => /\bup\s+to\s+(?:£\s?)?\d/i.test(title);

const pounds = (amount: number) => `£${Number.isInteger(amount) ? amount : amount.toFixed(2)}`;

/** "£20", or nothing when there is no minimum. */
const minSpendOf = (offer: WordedOffer) => {
  const spend = offer.minOrder || offer.requiredSpend || 0;
  return spend > 0 ? pounds(spend) : '';
};

const SMALL_WORDS = new Set(['a', 'an', 'and', 'at', 'by', 'for', 'from', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);

/** "any 2 large pizzas with a drink" → "Any 2 Large Pizzas with a Drink". Words with capitals of their own keep them. */
function titleCase(text: string): string {
  return text
    .split(' ')
    .map((word, i) => (i > 0 && SMALL_WORDS.has(word.toLowerCase()) ? word.toLowerCase() : word.replace(/(^|[("“‘/-])([a-z])/g, (_, before: string, letter: string) => before + letter.toUpperCase())))
    .join(' ');
}

/** Within a sentence "Garlic bread" is "garlic bread", and "Any 12" Pizza" "any 12" Pizza"; "Munch Box" is a name, and stays. */
const midSentence = (text: string) =>
  /^[A-Z][a-z]+(?: [^A-Z\s]+)+$/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text.replace(/^(?:Any|All|Selected|A|An|The|Every|Half|Your|Our|One|Two|Three)\b/, (word) => word.toLowerCase());

interface Deal {
  /** "15% Off Over £20" */
  title: string;
  /** "Get 15% off orders over £20" */
  sentence: string;
  /** The sentence already has the minimum spend, or how it is ordered. */
  says: { minSpend?: boolean; orderType?: boolean };
}

/** What the customer gets, in words; null when the offer's fields don't say it. */
function dealOf(offer: WordedOffer): Deal | null {
  const { discountType, value } = offer;
  const item = offer.item?.trim().replace(/[\s.,;:!]+$/, '') || undefined;
  const minSpend = minSpendOf(offer);
  const over = minSpend && ` Over ${minSpend}`;
  const onOrdersOver = minSpend && ` on orders over ${minSpend}`;

  switch (discountType) {
    case 'percent':
    case 'fixed':
    case 'collection_discount':
    case 'delivery_discount': {
      // A collection or delivery discount can be either; its unit is stored with it
      const unit = discountType === 'percent' ? 'percent' : discountType === 'fixed' ? 'pounds' : offer.valueUnit;
      if (!unit || !(value > 0) || (unit === 'percent' && value > 100)) return null;
      const amount = unit === 'percent' ? `${value}%` : pounds(value);
      const orders = discountType === 'collection_discount' ? 'collection orders' : discountType === 'delivery_discount' ? 'delivery orders' : '';
      const [off, getOff] = offer.upTo ? [`Up to ${amount} Off`, `Get up to ${amount} off`] : [`${amount} Off`, `Get ${amount} off`];
      const says = { minSpend: true, orderType: !!orders };
      if (item) {
        return {
          title: `${off} ${titleCase(item)}${orders && ` on ${titleCase(orders)}`}${over}`,
          sentence: `${getOff} ${midSentence(item)}${orders ? ` on ${orders}${minSpend && ` over ${minSpend}`}` : onOrdersOver}`,
          says,
        };
      }
      return {
        title: `${off}${orders && ` ${titleCase(orders)}`}${over}`,
        sentence: `${getOff}${orders || minSpend ? ` ${orders || 'orders'}` : ''}${minSpend && ` over ${minSpend}`}`,
        says,
      };
    }
    case 'free_item': {
      const free = item?.replace(/^free\s+/i, '');
      return free ? { title: `Free ${titleCase(free)}`, sentence: `Free ${midSentence(free)}${minSpend && ` with orders over ${minSpend}`}`, says: { minSpend: true } } : null;
    }
    case 'free_delivery':
      return { title: `Free Delivery${over}`, sentence: `Free delivery${onOrdersOver}`, says: { minSpend: true, orderType: true } };
    case 'bogof':
      // "Buy one 16 inch pizza get one 8 inch free" is the whole deal; "All burgers" is what it is on
      if (item && /^buy\b/i.test(item)) return { title: titleCase(item), sentence: item, says: {} };
      return { title: `Buy 1 Get 1 Free${item ? ` on ${titleCase(item)}` : ''}`, sentence: `Buy 1 get 1 free${item ? ` on ${midSentence(item)}` : ''}`, says: {} };
    default: {
      const price = offerPrice(offer);
      if (price !== undefined && (item || discountType === 'meal_deal')) {
        const what = item ?? 'Meal deal';
        return { title: `${titleCase(what)} for ${pounds(price)}`, sentence: `${what} for ${pounds(price)}`, says: {} };
      }
      // "Buy 2 Get 1 Free", or what an owner entered for a deal without a price. A meal deal needs one.
      return item && discountType !== 'meal_deal' ? { title: titleCase(item), sentence: item, says: {} } : null;
    }
  }
}

const capitalised = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "15% Off Over £20 at Me 2 You Pizza, Rednal"; "Offer at Spice Fusion" when the fields don't say what the deal is. */
export function offerTitle(offer: WordedOffer, business: OfferedBy): string {
  return `${capitalised(dealOf(offer)?.title ?? 'Offer')} at ${takeawayPlace(business ?? UNNAMED)}`;
}

const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** "Monday to Thursday only", "Tuesday only", "Monday, Wednesday and Friday only"; null for every day. */
function daysOnly(days: string[] | undefined): string | null {
  const on = WEEK.flatMap((day, i) => (days?.includes(day) ? [i] : []));
  if (!on.length || on.length === 7) return null;
  const names = on.map((i) => DAY_NAMES[i]);
  const inARow = on.at(-1)! - on[0] === on.length - 1;
  if (inARow && on.length > 2) return `${names[0]} to ${names.at(-1)} only`;
  return `${[names.slice(0, -1).join(', '), names.at(-1)].filter(Boolean).join(' and ')} only`;
}

/** How it can be ordered, when that was said: by its website, or by the owner in the offer form. */
function orderTypesOf(offer: WordedOffer): string | null {
  const stated = offer.orderTypes ?? [];
  if (offer.delivery === false && offer.collection !== false) return 'Collection only';
  if (offer.collection === false && offer.delivery !== false) return 'Delivery only';
  if (stated.includes('collection') && stated.includes('delivery')) return 'Collection and delivery';
  return stated.length ? `On ${stated[0]} orders` : null;
}

/** Search results cut a description off after about this many characters. */
const SEARCH_MAX = 160;
const ORDER_DIRECT = 'Order direct.';

/**
 * "Get 15% off orders over £20 at Me 2 You Pizza in Rednal. Collection and delivery. Order direct." With `full`, every
 * detail there is; otherwise as many as a search result shows.
 */
export function offerDescription(offer: WordedOffer, business: OfferedBy, { full = false } = {}): string {
  const deal = dealOf(offer);
  const { dailyStartTime: from, dailyEndTime: until } = offer;
  const details = [
    !deal?.says.minSpend && minSpendOf(offer) && `Minimum order ${minSpendOf(offer)}`,
    offer.maxDiscount && offer.maxDiscount > 0 && `Maximum discount ${pounds(offer.maxDiscount)}`,
    !deal?.says.orderType && orderTypesOf(offer),
    offer.newCustomersOnly && 'New customers only',
    daysOnly(offer.eligibleWeekdays),
    from && until && !(from === '00:00' && until === '23:59') && `From ${from} to ${until}`,
    offer.endsAt && `Ends ${new Date(offer.endsAt).toLocaleDateString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'long', year: 'numeric' })}`,
  ];
  let text = `${capitalised(deal?.sentence ?? 'See this offer')} at ${takeawayPlace(business ?? UNNAMED, ' in ')}.`;
  for (const detail of details) {
    if (detail && (full || `${text} ${detail}. ${ORDER_DIRECT}`.length <= SEARCH_MAX)) text += ` ${detail}.`;
  }
  return `${text} ${ORDER_DIRECT}`;
}
