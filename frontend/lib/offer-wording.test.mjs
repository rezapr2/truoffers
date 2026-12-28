import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { offerDescription, offerTitle } from './offer-wording.ts';

const pizza = { name: 'Me 2 You Pizza', town: 'Rednal' };
const offer = (fields) => ({ discountType: 'percent', value: 0, minOrder: 0, ...fields });
const title = (fields, business = pizza) => offerTitle(offer(fields), business);
const description = (fields, business = pizza, options) => offerDescription(offer(fields), business, options);

describe('offer titles', () => {
  it('money off', () => {
    assert.equal(title({ value: 15, minOrder: 20 }), '15% Off Over £20 at Me 2 You Pizza, Rednal');
    assert.equal(title({ value: 15 }), '15% Off at Me 2 You Pizza, Rednal');
    assert.equal(title({ discountType: 'fixed', value: 5, minOrder: 30 }), '£5 Off Over £30 at Me 2 You Pizza, Rednal');
    assert.equal(title({ discountType: 'fixed', value: 2.5, minOrder: 19.99 }), '£2.50 Off Over £19.99 at Me 2 You Pizza, Rednal');
    assert.equal(title({ value: 30, upTo: true, item: 'Selected items' }), 'Up to 30% Off Selected Items at Me 2 You Pizza, Rednal');
    assert.equal(title({ value: 30, item: 'Munch Box', minOrder: 10 }), '30% Off Munch Box Over £10 at Me 2 You Pizza, Rednal');
    // Its minimum is a spend rather than an order: the same to a customer
    assert.equal(title({ value: 10, requiredSpend: 25 }), '10% Off Over £25 at Me 2 You Pizza, Rednal');
  });

  it('a collection or delivery discount is in percent or pounds only when that is known', () => {
    assert.equal(title({ discountType: 'collection_discount', value: 15, valueUnit: 'percent', minOrder: 10 }), '15% Off Collection Orders Over £10 at Me 2 You Pizza, Rednal');
    assert.equal(title({ discountType: 'delivery_discount', value: 2, valueUnit: 'pounds' }), '£2 Off Delivery Orders at Me 2 You Pizza, Rednal');
    assert.equal(title({ discountType: 'collection_discount', value: 15 }), 'Offer at Me 2 You Pizza, Rednal');
  });

  it('free items and free delivery', () => {
    const curry = { name: 'Dial A Curry', town: 'Birmingham' };
    assert.equal(title({ discountType: 'free_item', item: 'Naan', minOrder: 15 }, curry), 'Free Naan at Dial A Curry, Birmingham');
    // As an owner may type it
    assert.equal(title({ discountType: 'free_item', item: 'free garlic bread ' }, curry), 'Free Garlic Bread at Dial A Curry, Birmingham');
    assert.equal(title({ discountType: 'free_delivery', minOrder: 15 }, curry), 'Free Delivery Over £15 at Dial A Curry, Birmingham');
  });

  it('two for one, multi-buys and priced deals', () => {
    assert.equal(title({ discountType: 'bogof' }), 'Buy 1 Get 1 Free at Me 2 You Pizza, Rednal');
    assert.equal(title({ discountType: 'bogof', item: 'all burgers' }), 'Buy 1 Get 1 Free on All Burgers at Me 2 You Pizza, Rednal');
    assert.equal(title({ discountType: 'bogof', item: 'Buy one 16 inch pizza get one 8 inch free' }), 'Buy One 16 Inch Pizza Get One 8 Inch Free at Me 2 You Pizza, Rednal');
    assert.equal(title({ discountType: 'multi_buy', item: 'Any 2x 16" Pizza', value: 27.99, promotionalPrice: 27.99 }), 'Any 2x 16" Pizza for £27.99 at Me 2 You Pizza, Rednal');
    assert.equal(title({ discountType: 'multi_buy', item: 'Buy 2 get 1 free' }), 'Buy 2 Get 1 Free at Me 2 You Pizza, Rednal');
    assert.equal(title({ discountType: 'meal_deal', value: 13.49 }), 'Meal Deal for £13.49 at Me 2 You Pizza, Rednal');
    assert.equal(title({ discountType: 'meal_deal', item: 'burger, fries and a BBQ dip', promotionalPrice: 8 }), 'Burger, Fries and a BBQ Dip for £8 at Me 2 You Pizza, Rednal');
  });

  it('says only "Offer" when the details are missing', () => {
    for (const fields of [{}, { discountType: 'free_item', minOrder: 40 }, { discountType: 'free_item', item: '  ' }, { discountType: 'custom', promotionalPrice: 9 }, { discountType: 'meal_deal' }, { value: 150 }]) {
      assert.equal(title(fields, { name: 'Spice Fusion' }), 'Offer at Spice Fusion');
    }
  });

  it('leaves the area out when there is none, or the name has it', () => {
    assert.equal(title({ value: 10 }, { name: 'Spice Fusion', town: ' ' }), '10% Off at Spice Fusion');
    assert.equal(title({ value: 10 }, { name: 'Pizza Hub Birmingham', town: 'Birmingham' }), '10% Off at Pizza Hub Birmingham');
    assert.equal(title({ value: 10 }, null), '10% Off at a local takeaway');
  });
});

describe('offer descriptions', () => {
  it('money off, with how it can be ordered', () => {
    assert.equal(
      description({ value: 15, minOrder: 20, orderTypes: ['collection', 'delivery'], collection: true, delivery: true }),
      'Get 15% off orders over £20 at Me 2 You Pizza in Rednal. Collection and delivery. Order direct.',
    );
    assert.equal(description({ value: 15, collection: true, delivery: false }), 'Get 15% off at Me 2 You Pizza in Rednal. Collection only. Order direct.');
    assert.equal(
      description({ discountType: 'collection_discount', value: 15, valueUnit: 'percent', minOrder: 10, orderTypes: ['collection'], collection: true, delivery: false }),
      'Get 15% off collection orders over £10 at Me 2 You Pizza in Rednal. Order direct.',
    );
  });

  it('never says what nobody stated: both order types are on by default', () => {
    assert.equal(description({ value: 15, minOrder: 20, collection: true, delivery: true }), 'Get 15% off orders over £20 at Me 2 You Pizza in Rednal. Order direct.');
  });

  it('other deals, their minimum spend once', () => {
    assert.equal(description({ discountType: 'free_item', item: 'Naan', minOrder: 15 }), 'Free Naan with orders over £15 at Me 2 You Pizza in Rednal. Order direct.');
    assert.equal(description({ discountType: 'free_item', item: 'Garlic bread' }), 'Free garlic bread at Me 2 You Pizza in Rednal. Order direct.');
    assert.equal(description({ value: 30, item: 'Munch Box' }), 'Get 30% off Munch Box at Me 2 You Pizza in Rednal. Order direct.');
    assert.equal(description({ discountType: 'bogof', item: 'All burgers', minOrder: 12 }), 'Buy 1 get 1 free on all burgers at Me 2 You Pizza in Rednal. Minimum order £12. Order direct.');
    assert.equal(description({ discountType: 'free_item', minOrder: 40 }, { name: 'Spice Fusion' }), 'See this offer at Spice Fusion. Minimum order £40. Order direct.');
  });

  it('adds the cap, days, hours and end date it has', () => {
    const all = { value: 15, maxDiscount: 25, eligibleWeekdays: ['thu', 'mon', 'tue', 'wed'], dailyStartTime: '12:00', dailyEndTime: '17:00', endsAt: '2027-06-30T22:59:59.999Z', newCustomersOnly: true };
    assert.equal(
      description(all, pizza, { full: true }),
      'Get 15% off at Me 2 You Pizza in Rednal. Maximum discount £25. New customers only. Monday to Thursday only. From 12:00 to 17:00. Ends 30 June 2027. Order direct.',
    );
    assert.match(description({ value: 15, eligibleWeekdays: ['tue'] }), / Tuesday only\. /);
    assert.match(description({ value: 15, eligibleWeekdays: ['mon', 'wed', 'fri'] }), / Monday, Wednesday and Friday only\. /);
    assert.match(description({ value: 15, eligibleWeekdays: ['sat', 'sun'] }), / Saturday and Sunday only\. /);
    // Every day, all day
    assert.equal(description({ value: 15, eligibleWeekdays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], dailyStartTime: '00:00', dailyEndTime: '23:59' }), 'Get 15% off at Me 2 You Pizza in Rednal. Order direct.');
  });

  it('keeps to what a search result shows, in whole sentences', () => {
    const long = { value: 20, minOrder: 20, maxDiscount: 25, newCustomersOnly: true, eligibleWeekdays: ['mon'], dailyStartTime: '13:05', dailyEndTime: '23:55', endsAt: '2027-01-01T00:00:00Z' };
    const text = description(long, { name: 'Hot Stuff Pizza - Handsworth Wood', town: 'Birmingham' });
    assert.ok(text.length <= 160, text);
    assert.match(text, /\. Order direct\.$/);
  });
});
