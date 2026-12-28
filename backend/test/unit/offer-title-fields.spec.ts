import { DiscountType, OfferStatus } from '../../src/common/enums';
import { findMaxDiscount, isUnnamedFreebie, offerItemOf, withoutOfferLabel } from '../../src/common/offer-item';
import { offerSlug, withPublicTitle } from '../../src/common/public-offer';
import { titleFieldsFrom } from '../../src/offers/offers.service';
import { moderationFlags } from '../../src/offers/offer-publishing.service';
import { titleBackfillOf, unnamedCandidateFlags } from '../../src/scripts/offer-title-backfill';

// The fields an offer's title and description are written from (frontend/lib/offer-wording.ts)

describe('what an offer is on, read from its words', () => {
  const item = (discountType: DiscountType, title: string, more: object = {}) => offerItemOf({ discountType, title, ...more });

  it.each([
    [DiscountType.PERCENT, '15% off orders over £20', undefined],
    [DiscountType.PERCENT, '10% Discount On All Online Orders!', undefined],
    [DiscountType.PERCENT, 'Spend over £20, get 20% off', undefined],
    [DiscountType.PERCENT, '10% Off over £20.00 if delivery', undefined],
    [DiscountType.PERCENT, '30% OFF Munch Box', 'Munch Box'],
    [DiscountType.PERCENT, '30% off select items', 'Selected items'],
    [DiscountType.COLLECTION_DISCOUNT, '15% off collection orders over £10', undefined],
    [DiscountType.FREE_ITEM, 'FREE Naan', 'Naan'],
    [DiscountType.FREE_ITEM, 'FREE smashed burger with orders over £15', 'smashed burger'],
    [DiscountType.FREE_ITEM, 'Free offer with orders over £40', undefined],
    [DiscountType.BOGOF, '2 for 1 on all burgers Mon–Wed', 'all burgers'],
    [DiscountType.BOGOF, 'Buy One 16inch Pizza Get One 8inch For Free', 'Buy One 16inch Pizza Get One 8inch For Free'],
  ])('%s: %s', (type, title, expected) => {
    const found = item(type, title);
    expect(found?.toLowerCase()).toBe(expected?.toLowerCase());
  });

  it('takes a free gift at its word, though it isn’t a name', () => {
    expect(item(DiscountType.FREE_ITEM, 'Free gift on orders over £34', { freeItem: 'gift' })).toBe('gift');
    expect(item(DiscountType.FREE_ITEM, 'Free offer with orders over £40', { freeItem: 'offer' })).toBeUndefined();
  });

  it('names a deal that has a price without its price or its number on the menu', () => {
    expect(item(DiscountType.MULTI_BUY, 'Any 2x 16" Pizza', { promotionalPrice: 27.99 })).toBe('Any 2x 16" Pizza');
    expect(item(DiscountType.MEAL_DEAL, 'Offer 6: Any pizza, any size.', { promotionalPrice: 11.99 })).toBe('Any pizza, any size');
    expect(item(DiscountType.MEAL_DEAL, 'Student Meal Deal 1: Any regular 8” pizza with fries & a can drink', { promotionalPrice: 8 })).toBe('Student Meal Deal');
    // Too much to be a name
    expect(item(DiscountType.MEAL_DEAL, 'Offer 1: Enjoy our Offer 1 featuring a delicious 10" Pizza. Choose from the base, crust, and extras.', { promotionalPrice: 13.49 })).toBeUndefined();
  });

  it('knows a free offer that doesn’t say what is free', () => {
    const unnamed = (value?: string) => isUnnamedFreebie({ discountType: DiscountType.FREE_ITEM, item: value });
    expect([undefined, '', 'offer', 'Free item', 'a gift'].map(unnamed)).toEqual([true, true, true, true, true]);
    expect(['Naan', 'garlic bread', '7up'].map(unnamed)).toEqual([false, false, false]);
    expect(isUnnamedFreebie({ discountType: DiscountType.PERCENT })).toBe(false);
  });

  it('finds the most a percentage takes off', () => {
    expect(findMaxDiscount('Up to £25 off. Not with other offers')?.value).toBe(25);
    expect(findMaxDiscount('Maximum discount £7.50')?.value).toBe(7.5);
    expect(findMaxDiscount('On orders up to £25')).toBeUndefined();
    expect(findMaxDiscount('Minimum order £20')).toBeUndefined();
  });
});

describe('labels and addresses', () => {
  it('takes the menu’s number for a deal off its title', () => {
    expect(withoutOfferLabel('Offer 1: Any pizza')).toBe('Any pizza');
    expect(withoutOfferLabel('Deal 2A - Family feast')).toBe('Family feast');
    expect(withoutOfferLabel('Student Meal Deal 1: Any pizza')).toBe('Student Meal Deal: Any pizza');
    expect(withoutOfferLabel('2 for 1 pizzas')).toBe('2 for 1 pizzas');
    expect(withoutOfferLabel('Offers over £20')).toBe('Offers over £20');
  });

  it('keeps the address of an offer when its title loses the label, and shows a title that is only a label', () => {
    expect(withPublicTitle({ title: 'Offer 6: Any pizza' }, 'Hot Stuff')).toEqual({ title: 'Any pizza', slug: 'offer-6-any-pizza-hot-stuff' });
    expect(withPublicTitle({ title: 'Offer 1' }, 'Hot Stuff').title).toBe('Offer 1');
  });

  it('writes prices in an address as they are said', () => {
    expect(offerSlug('10% Off over £20.00 if delivery', 'Caspian Pizza Harborne')).toBe('10-off-over-20-if-delivery-caspian-pizza-harborne');
    expect(offerSlug('Any 2 for £19.99', 'Slice')).toBe('any-2-for-19-99-slice');
    // Everything else stays where it was
    expect(offerSlug('15% off orders over £20', 'Me 2 You Pizza')).toBe('15-off-orders-over-20-me-2-you-pizza');
    expect(offerSlug('Any 2x 16" Pizza', 'Bearwood Pizza')).toBe('any-2x-16-pizza-bearwood-pizza');
  });
});

describe('fields from the offer form', () => {
  const dto = (fields: object) => ({ title: '20% off everything', discountType: DiscountType.PERCENT, value: 20, ...fields }) as any;

  it('keeps the owner’s words, and what they entered', () => {
    expect(titleFieldsFrom(dto({ description: 'All week long.', item: ' All pizzas ', maxDiscount: 10, collection: true, delivery: false }))).toEqual({
      originalText: '20% off everything\nAll week long.',
      item: 'All pizzas',
      valueUnit: 'percent',
      upTo: undefined,
      orderTypes: ['collection'],
    });
  });

  it('reads the item from the title for a client that doesn’t send one', () => {
    expect(titleFieldsFrom(dto({ title: 'Free garlic bread', discountType: DiscountType.FREE_ITEM })).item).toBe('garlic bread');
    expect(titleFieldsFrom(dto({ title: 'Free garlic bread', discountType: DiscountType.FREE_ITEM, item: '' })).item).toBeUndefined();
  });

  it('leaves the website’s words alone until the owner changes them', () => {
    const current = { title: 'FREE Naan', description: undefined, originalText: 'FREE Naan. Spend £15', discountType: DiscountType.FREE_ITEM, item: 'Naan' } as any;
    expect(titleFieldsFrom(dto({ title: 'FREE Naan', discountType: DiscountType.FREE_ITEM, minOrder: 20 }), current)).not.toHaveProperty('originalText');
    expect(titleFieldsFrom(dto({ title: 'Free naan bread', discountType: DiscountType.FREE_ITEM }), current).originalText).toBe('Free naan bread');
  });

  it('drops the maximum discount of an offer that is no longer a percentage', () => {
    const current = { title: '20% off', discountType: DiscountType.PERCENT, maxDiscount: 10 } as any;
    expect(titleFieldsFrom(dto({ title: '£5 off', discountType: DiscountType.FIXED, value: 5 }), current)).toMatchObject({ valueUnit: 'pounds', maxDiscount: undefined });
  });

  it('holds a free offer for a moderator until it says what is free', () => {
    const flags = (item?: string) =>
      moderationFlags({ title: 'Free offer', displayLabel: 'Freebie', discountType: DiscountType.FREE_ITEM, value: 0, item } as any, {} as any, { bannedWords: [], maxDiscountPercent: 70 } as any, []);
    expect(flags()).toEqual(['free_item_unnamed']);
    expect(flags('Garlic bread')).toEqual([]);
  });
});

describe('offers from before these fields', () => {
  const stored = (fields: object) => ({ origin: 'scraper', status: OfferStatus.ACTIVE, collection: true, delivery: true, ...fields });

  it('fills them in from what is stored of the offer', () => {
    expect(
      titleBackfillOf(
        stored({
          title: '15% off orders over £20',
          discountType: 'percent',
          terms: 'Up to £25 off',
          evidence: { collectionEligible: { text: 'x' }, deliveryEligible: { text: 'x' } },
          sources: [{ url: 'https://x.test', excerpt: '15% off · orders over £20' }],
        }),
        null,
      ),
    ).toEqual({ originalText: '15% off\norders over £20', valueUnit: 'percent', maxDiscount: 25, orderTypes: ['collection', 'delivery'] });
  });

  it('says how it can be ordered only when that was stated', () => {
    expect(titleBackfillOf(stored({ title: '10% off', discountType: 'percent' }), null)).not.toHaveProperty('orderTypes');
    expect(titleBackfillOf(stored({ title: '10% off', discountType: 'percent', delivery: false }), null)).toMatchObject({ orderTypes: ['collection'] });
  });

  it('knows the unit of a collection discount from its find, else its label', () => {
    const offer = stored({ title: '15% off collection', discountType: 'collection_discount', value: 15 });
    expect(titleBackfillOf(offer, { discountPercentage: 15 })).toMatchObject({ valueUnit: 'percent' });
    expect(titleBackfillOf({ ...offer, displayLabel: '£2 collect' }, null)).toMatchObject({ valueUnit: 'pounds' });
    expect(titleBackfillOf(offer, null)).not.toHaveProperty('valueUnit');
  });

  it('sends a live free offer that names nothing to a moderator, once, and leaves one that is over', () => {
    const spice = { title: 'Free offer with orders over £25.00', discountType: 'free_item', freeItem: 'offer', minOrder: 25 };
    expect(titleBackfillOf(stored(spice), null)).toMatchObject({ moderationFlags: ['free_item_unnamed'] });
    expect(titleBackfillOf(stored({ ...spice, moderationFlags: ['free_item_unnamed'] }), null)).not.toHaveProperty('moderationFlags');
    expect(titleBackfillOf(stored({ ...spice, status: OfferStatus.EXPIRED }), null)).not.toHaveProperty('moderationFlags');
    expect(unnamedCandidateFlags({ title: 'Free offer', offerType: 'free_item', freeItem: 'offer', flags: ['x'] })).toEqual(['x', 'free_item_unnamed']);
    expect(unnamedCandidateFlags({ title: 'Free naan', offerType: 'free_item', freeItem: 'naan' })).toBeNull();
  });

  it('never replaces a field that is there', () => {
    expect(titleBackfillOf(stored({ title: 'FREE Naan', discountType: 'free_item', item: 'Garlic naan', originalText: 'Kept' }), null)).toEqual({});
  });

  it('keeps an owner’s words as they are stored, and the platform’s data out', () => {
    expect(titleBackfillOf({ title: '2 for 1', description: 'Tuesdays', discountType: 'bogof', status: 'active' }, null).originalText).toBe('2 for 1\nTuesdays');
    // Once, when the description only repeats the title
    const deal = (title: string, description: string) => titleBackfillOf(stored({ title, description, discountType: 'meal_deal', value: 9 }), null).originalText;
    expect(deal('Offer 6: Any pizza, any size.', 'Offer 6: Any pizza, any size..')).toBe('Offer 6: Any pizza, any size.');
    expect(deal('Offer 1: A 10" pizza. Add a dip,…', 'Offer 1: A 10" pizza. Add a dip, and a drink.')).toBe('Offer 1: A 10" pizza. Add a dip, and a drink.');
    const foodhub = stored({ title: '15% off orders over £20', discountType: 'percent', adapterId: 'provider-foodhub', sources: [{ url: 'x', excerpt: '{"type":"PERCENTAGE","min_order":20}' }] });
    expect(titleBackfillOf(foodhub, null)).not.toHaveProperty('originalText');
  });
});
