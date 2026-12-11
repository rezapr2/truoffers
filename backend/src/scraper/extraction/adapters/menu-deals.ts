import { collapse } from '../text';

// Menu categories that hold deals rather than ordinary dishes ("Meal Deals", "Collection Offers", "Double Saver").
export const OFFER_CATEGORY = /\b(special offers?|offers|deals|meal deals|promotions?|savers?)\b/i;
const BUNDLE = /\b(deal|special|family|treat|combo|meal|bundle|feast|box|platter)\b/i;
// Names that only number a deal ("Offer 1", "Pizza Deal 2A"); the description says what it is.
const NUMBERED = /^[a-z ]*\b(?:offer|deal)\s*\d+[a-z]?$/i;
const QUANTITY = /\b(\d)\s*x\b/i;
// "Buy any 2 small pizzas": a count of whole items, not a size ("Any 8" pizza").
const COUNTED = /^(?:buy\s+)?any\s+(\d)\s+(?=[a-z])/i;

export const pounds = (price: number) => `£${Number.isInteger(price) ? price : price.toFixed(2)}`;

// "Any 2 x 10" Pizzas, 2x Fries & 2 Cans" has three parts; "Any 2 X 8" Pizzas" has one.
function parts(description: string): number {
  return description.split(/,|&|\+|\bwith\b|\band\b/i).filter((part) => part.trim()).length;
}

// What a meal deal adds to the main item ("8\" Pizza With Fries And Drink"), unlike a list of toppings.
const MEAL_EXTRA = /\b(fries|chips|drinks?|cans?|bottles?|pop|sides?|garlic bread|dips?|wedges|nuggets|wings|dessert)\b/i;

// A menu item that is a deal in itself: named as one ("Exclusive Deal", "Family Feast"), or a meal of several things.
export function isDealItem(rawName: string, rawDescription: string): boolean {
  const description = collapse(rawDescription);
  return BUNDLE.test(collapse(rawName)) || (parts(description) >= 2 && MEAL_EXTRA.test(description));
}

// "Meal Deal 3" or "8" Double Saver" alone doesn't say what the customer gets; the menu's description does.
export function dealTitle(rawName: string, rawDescription: string): string {
  const name = collapse(rawName);
  const description = collapse(rawDescription);
  return description && !name.toLowerCase().includes(description.toLowerCase()) ? `${name}: ${description}` : name;
}

/**
 * The benefit of a deal that a menu states only as a price: a multi-buy ("Any 2 x 8" Pizzas" for £13.99), a
 * bundle ("Meal Deal 3"), or a single item at a deal price ("Any 8" pizza" for £5.99).
 */
export function dealBenefitText(rawName: string, rawDescription: string, price: number): string {
  const name = collapse(rawName);
  const description = collapse(rawDescription);
  const single = parts(description) === 1;
  const quantity = QUANTITY.exec(name)?.[1] ?? (single ? (QUANTITY.exec(description)?.[1] ?? COUNTED.exec(description)?.[1]) : undefined);
  if (quantity && Number(quantity) >= 2) return `${quantity} for ${pounds(price)}`;
  if (BUNDLE.test(name) || parts(description) >= 2) return `Meal deal for ${pounds(price)}`;
  const subject = NUMBERED.test(name) && description ? description : name;
  return `${/^(any|all|every)\b/i.test(subject) ? '' : 'Any '}${subject} only ${pounds(price)}`;
}
