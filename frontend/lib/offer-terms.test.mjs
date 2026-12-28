import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';

// offer-display imports its neighbours the way the bundler wants, without ".ts"
registerHooks({
  resolve: (specifier, context, next) => next(/^\.\/[\w-]+$/.test(specifier) ? `${specifier}.ts` : specifier, context),
});
const { offerTerms, writtenTerms } = await import('./offer-display.ts');

const now = new Date('2026-12-28T12:00:00Z');
const offer = (fields) => ({ collection: true, delivery: true, minOrder: 0, maxRedemptions: 0, ...fields });
const terms = (fields) => Object.fromEntries(offerTerms(offer(fields), now).map((term) => [term.label, term.value]));

describe('key terms', () => {
  it('says the most it takes off, and that it has no end date', () => {
    assert.deepEqual(terms({ minOrder: 20, maxDiscount: 25 }), {
      Days: 'Every day',
      Times: 'Any time they’re open',
      Ends: 'No end date',
      For: 'Collection & Delivery',
      'Min order': '£20',
      'Max discount': 'Up to £25 off',
    });
  });

  it('lists the limits an offer has, and only those', () => {
    const all = terms({
      startsAt: '2027-01-04T00:00:00Z',
      endsAt: '2027-01-31T18:00:00Z',
      eligibleWeekdays: ['mon', 'tue', 'wed'],
      dailyStartTime: '17:00',
      dailyEndTime: '21:00',
      delivery: false,
      newCustomersOnly: true,
      maxRedemptions: 50,
    });
    assert.match(all.Starts, /4 January 2027$/);
    assert.match(all.Ends, /31 January 2027, 18:00$/);
    assert.equal(all.Days, 'Mon–Wed');
    assert.equal(all.Times, '17:00–21:00');
    assert.equal(all.For, 'Collection only');
    assert.equal(all.Who, 'New customers only');
    assert.equal(all.Limit, 'First 50 customers');
    assert.ok(!('Min order' in all) && !('Max discount' in all));
    // Already started
    assert.ok(!('Starts' in terms({ startsAt: '2026-12-01T00:00:00Z' })));
  });
});

describe('written terms', () => {
  const written = (text, fields) => writtenTerms(offer({ terms: text, ...fields }));

  it('are left out when the key terms say all of it', () => {
    assert.equal(written('Up to £25 off', { maxDiscount: 25 }), null);
    assert.equal(written('New customers only. Up to £25 off.', { maxDiscount: 25, newCustomersOnly: true }), null);
    assert.equal(written('13:05–23:55. Up to £25 off', { maxDiscount: 25, dailyStartTime: '13:05', dailyEndTime: '23:55' }), null);
    assert.equal(written('Collection only', { delivery: false }), null);
    assert.equal(written('  '), null);
    assert.equal(written(undefined), null);
  });

  it('are shown whole when any of it is new, or differs', () => {
    assert.equal(written('Up to £25 off. Not valid with other offers.', { maxDiscount: 25 }), 'Up to £25 off. Not valid with other offers.');
    assert.equal(written('Up to £25 off'), 'Up to £25 off');
    assert.equal(written('Up to £25 off', { maxDiscount: 20 }), 'Up to £25 off');
    assert.equal(written('Students-only offer.'), 'Students-only offer.');
  });
});
