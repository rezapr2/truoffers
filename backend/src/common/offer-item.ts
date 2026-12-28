import { findFixedAmount, findFreeItem, findPercentage } from '../scraper/extraction/offer-patterns';
import { collapse } from '../scraper/extraction/text';
import { DiscountType } from './enums';

/*
 * The short name of what an offer is on ("Naan", "All pizzas", "Any 2x 16" Pizza"), read from its own words. The
 * search title is built from it, so anything unclear is left out rather than guessed.
 */

export const ITEM_MAX = 60;
/** The text of an offer as its website or its owner put it. */
export const ORIGINAL_TEXT_MAX = 2000;
/** An offer of something free that doesn't say what: a moderator looks at it. */
export const FREE_ITEM_UNNAMED = 'free_item_unnamed';

// A menu's name for one of several deals: "Offer 1: ", "Deal 2A - ", "Special Offer No. 3".
const NUMBERED_LABEL = /^(?:(?:special|menu)\s+)?(?:offers?|deals?)\s*(?:no\.?\s*|number\s+|#\s*)?\d+[a-z]?\s*(?:[:\-–—.)]+\s*|$)/i;
// The same with a word that says something: "Student Meal Deal 1: ", which only loses its number.
const QUALIFIED_LABEL = /^([a-z][a-z' &-]*?\b(?:offers?|deals?))\s*(?:no\.?\s*|number\s+|#\s*)?\d+[a-z]?\s*(?=[:\-–—]|$)/i;

/** "Offer 1: Any pizza" → "Any pizza"; "Student Meal Deal 1: Any pizza" → "Student Meal Deal: Any pizza". */
export function withoutOfferLabel(title: string): string {
  const text = collapse(title);
  const plain = text.replace(NUMBERED_LABEL, '');
  return plain !== text ? plain : text.replace(QUALIFIED_LABEL, '$1');
}

const GENERIC_WORD = String.raw`(?:offers?|deals?|items?|gifts?|products?|things?|something|extras?|treats?|surprises?|goods|stuff|food|menu\s+items?|specials?)`;
const UNNAMED_ITEM = new RegExp(String.raw`^(?:(?:an?|the|your|our|any|one|1|free|special|extra|select(?:ed)?|mystery|surprise)\s+)*${GENERIC_WORD}$`, 'i');

/** Whether the words say what it is: "Naan" does; "offer", "item" and "gift" don't. */
export function namesAnItem(item: string | null | undefined): boolean {
  const text = collapse(item ?? '').replace(/[.,;:!]+$/, '');
  return /[a-z]{2}/i.test(text) && !UNNAMED_ITEM.test(text);
}

// "MUNCH BOX" reads as shouting in a title; "BBQ" and "XL" are how those are written.
function unshout(text: string): string {
  const letters = text.replace(/[^a-z]/gi, '');
  if (letters.length < 5 || letters !== letters.toUpperCase()) return text;
  return text.toLowerCase().replace(/(^|[\s(/&-])([a-z])/g, (_, before: string, letter: string) => before + letter.toUpperCase());
}

function tidy(text: string): string {
  return unshout(collapse(text).replace(/^[\s,;:&–—-]+|[\s,;:.!–—-]+$/g, ''));
}

// Where the name of an item ends and its conditions begin.
const CONDITION =
  /\s*(?:[.!;:(|•·]|\s[-–—]\s|,\s*(?:when|with|on|for|collection|delivery)\b|£|\b(?:over|above|when|whenever|with|if|from|before|after|until|till|between|during|every|each|for|this|today|tonight|at|only|orders?|per|valid|using|use)\b|\bon\s+(?:(?:all|any|your|every|online|collection|delivery|first)\s+)*(?:orders?|collection|delivery|mon|tue|wed|thu|fri|sat|sun|week)|\b(?:mon|tues?|weds?|thurs?|fri|sat|sun)(?:day|nesday|sday|rsday|urday)?s?\b)/i;
// Words for the whole order: a discount on these is on everything.
const WHOLE_ORDER =
  /^(?:(?:all|any|every|your|the|our|whole|entire|total|full|first|1st|next|online|web|website|app|collection|collected|delivery|delivered|takeaway|food|and|&|or)\s+)*(?:online|web|website|app|collection|collected|delivery|delivered|takeaway|food|everything|menu|bill|total|basket|checkout|purchases?|spend|meals?|order(?:s|ing)?|discount)?$/i;
const SELECTED = /^(?:(?:on|our|the|all|some|certain)\s+)*(?:(?:select(?:ed)?|certain|some|chosen)\b.*|\d+\s+menu\s+categor(?:y|ies)|items?|products?)$/i;
export const SELECTED_ITEMS = 'Selected items';
const DISCOUNT_ITEM_MAX = 45;

/** What comes after "15% off": the items it is on, or nothing when it is on the order. */
function discountedItem(rest: string, products: string[] | null | undefined): string | undefined {
  const named = tidy(rest.replace(/^\s*(?:off|discount|savings?|reduction)\b/i, '').replace(/^\s*(?:on|of|for)?\s*(?:our|your|the)?\s+/i, ' ').split(CONDITION)[0] ?? '');
  const wholeOrder = !named || WHOLE_ORDER.test(named);
  if (wholeOrder) {
    if (!products?.length) return undefined;
    return products.length === 1 && products[0].length <= DISCOUNT_ITEM_MAX && namesAnItem(products[0]) ? tidy(products[0]) : SELECTED_ITEMS;
  }
  // On some items, but which ones isn't said in a few words
  return SELECTED.test(named) || named.length > DISCOUNT_ITEM_MAX || !namesAnItem(named) ? SELECTED_ITEMS : named;
}

const BOGOF = /\bbuy\s+(?:one|1|any|an?)\b\s*(.*?)[\s,]*(?:\band\s+|&\s*)?\bget\s+(?:one|1|another|an?|the\s+(?:second|2nd|other)|(?:second|2nd))\b\s*(.*?)\s*(?:\bfor\s+)?\bfree\b/i;
const TWO_FOR_ONE = /\b(?:2|two)\s*[-\s]?(?:for|4)[-\s]?\s*(?:1|one)\b|\bbogof?\b|\bb1g1\b|\b241\b/i;
const sameThing = (a: string, b: string) => {
  const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/s$/, '');
  return plain(a) === plain(b);
};

function bogofItem(title: string, products: string[] | null | undefined): string | undefined {
  const buy = BOGOF.exec(title);
  if (buy) {
    const [bought, free] = [tidy(buy[1]), tidy(buy[2]).replace(/^(?:of\s+)?(?:the\s+)?(?:same|equal value|equal or lesser value)$/i, '')];
    // "Buy One 16inch Pizza Get One 8inch For Free": not two of the same, so the whole phrase is the deal
    if (free && !sameThing(bought, free)) return phrase(tidy(buy[0]));
    if (bought) return namesAnItem(bought) ? phrase(bought) : SELECTED_ITEMS;
    return discountedItem(title.slice(buy.index + buy[0].length), products);
  }
  const two = TWO_FOR_ONE.exec(title);
  return discountedItem(two ? title.slice(two.index + two[0].length) : '', products);
}

const phrase = (text: string) => (text.length <= ITEM_MAX ? text : undefined);

// "Buy 2 get 1 free", "Buy 1 & Get 50% OFF on 2nd", "Buy one get one half price"
const MULTI_BUY = /^buy\b.*?\b(?:free|half[\s-]price|off(?:\s+(?:on\s+)?(?:the\s+)?(?:2nd|second)(?:\s+one)?)?)(?=\W|$)/i;
const NO_ITEM_IN_MULTI_BUY = /^buy\s+(?:one|two|three|\d)\s*(?:,|and|&)?\s*get\b/i;
const PRICE_TAIL = /\s*(?:[-–—:,]\s*)?(?:\b(?:for|now|at|from|only|just)\s+)*£\s?\d.*$/i;
const PRICED_ITEM_MAX = 45;

/** The name of a deal that has a price: "Any 2 large pizzas for £15.99" → "Any 2 large pizzas". */
function pricedItem(title: string): string | undefined {
  const name = tidy(withoutOfferLabel(title).replace(PRICE_TAIL, ''));
  if (!name) return undefined;
  const usable = (text: string) => text.length <= PRICED_ITEM_MAX && namesAnItem(text) && !/^meal\s+deal$/i.test(text) && !/\b(?:offer|deal)\s*\d/i.test(text) && !/[.!?]\s/.test(text);
  if (usable(name)) return name;
  // "Student Meal Deal: Any regular 8" pizza with fries & a can" is too long; what it is called isn't
  const called = tidy(/^([^:]{3,}):\s/.exec(name)?.[1] ?? '');
  return called && usable(called) ? called : undefined;
}

export interface ItemSource {
  discountType: DiscountType;
  title: string;
  freeItem?: string | null;
  applicableProducts?: string[] | null;
  promotionalPrice?: number | null;
}

/** What the offer is on, from what its website (or its owner) says about it. Undefined when it is the whole order, or unclear. */
export function offerItemOf(offer: ItemSource): string | undefined {
  const title = withoutOfferLabel(offer.title);
  const products = offer.applicableProducts;
  switch (offer.discountType) {
    case DiscountType.FREE_ITEM: {
      const found = [offer.freeItem, findFreeItem(title)?.value].map((item) => tidy(item ?? '').replace(/^(?:an?|some|your|the)\s+/i, ''));
      const named = found.find((item) => namesAnItem(item));
      // "Free gift" is what the takeaway calls it; "free offer" and "free item" say nothing
      return (named ?? found.find((item) => /^gift$/i.test(item)))?.slice(0, ITEM_MAX);
    }
    case DiscountType.PERCENT:
    case DiscountType.FIXED:
    case DiscountType.COLLECTION_DISCOUNT:
    case DiscountType.DELIVERY_DISCOUNT: {
      const amount = findPercentage(title) ?? findFixedAmount(title);
      if (!amount) return discountedItem('', products);
      // "All pizzas 20% off"
      const before = /^(?:all|any|every)\s+.+/i.exec(tidy(title.slice(0, amount.index)))?.[0];
      return discountedItem(before && !WHOLE_ORDER.test(before) ? before : title.slice(amount.index + amount.length), products);
    }
    case DiscountType.BOGOF:
      return bogofItem(title, products);
    case DiscountType.MULTI_BUY: {
      const deal = MULTI_BUY.exec(title)?.[0];
      if (!deal) return offer.promotionalPrice ? pricedItem(title) : undefined;
      return phrase(NO_ITEM_IN_MULTI_BUY.test(deal) && products?.length ? `${tidy(deal)} on ${SELECTED_ITEMS.toLowerCase()}` : tidy(deal));
    }
    case DiscountType.MEAL_DEAL:
    case DiscountType.CUSTOM:
      return offer.promotionalPrice ? pricedItem(title) : undefined;
    default:
      return undefined;
  }
}

/** Something free without saying what. */
export function isUnnamedFreebie(offer: { discountType: DiscountType; item?: string | null }): boolean {
  return offer.discountType === DiscountType.FREE_ITEM && !namesAnItem(offer.item);
}

/** What the value of a collection or delivery discount counts in, when its words say so: "15% off collection". */
export function unitSaid(title: string, value: number | undefined): 'percent' | 'pounds' | undefined {
  if (!value) return undefined;
  if (findPercentage(title)?.value.percent === value) return 'percent';
  return findFixedAmount(title)?.value === value ? 'pounds' : undefined;
}

/** "Up to 30% off" isn't "30% off". */
export const saysUpTo = (title: string) => /\bup\s+to\s+(?:£\s?)?\d/i.test(title);

const MONEY = String.raw`£\s?(\d{1,3}(?:\.\d{1,2})?)`;
// The most a percentage discount takes off: "Up to £25 off", "maximum discount £10", "(max £10)", "capped at £15".
const MAX_DISCOUNT = [
  new RegExp(String.raw`\bup\s+to\s+(?:a\s+)?(?:max(?:imum)?\s+(?:of\s+)?)?${MONEY}\s*(?:off|savings?|discount)\b`, 'i'),
  new RegExp(String.raw`\bmax(?:imum|\.)?\s*(?:discount|saving)s?\s*(?:is|of|:)?\s*${MONEY}`, 'i'),
  new RegExp(String.raw`\(\s*max(?:imum|\.)?\s*${MONEY}\s*\)`, 'i'),
  new RegExp(String.raw`\bcapped\s+at\s+${MONEY}`, 'i'),
];

export function findMaxDiscount(text: string | null | undefined): { value: number; index: number; length: number } | undefined {
  for (const pattern of MAX_DISCOUNT) {
    const found = pattern.exec(text ?? '');
    if (found && Number(found[1]) > 0) return { value: Number(found[1]), index: found.index, length: found[0].length };
  }
  return undefined;
}
