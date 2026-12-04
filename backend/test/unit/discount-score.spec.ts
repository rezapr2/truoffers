import { discountScore } from '../../src/search/search.service';

/** "Biggest discount" compares different kinds of offer on one rough scale. */
describe('discountScore', () => {
  it('ranks offers the way a customer would expect', () => {
    const ranked = [
      { name: '10% off', discountType: 'percent', value: 10 },
      { name: '2 for 1', discountType: 'bogof', value: 0 },
      { name: 'Free delivery', discountType: 'free_delivery', value: 0 },
      { name: '£5 off a £15 order', discountType: 'fixed', value: 5, minOrder: 15 },
      { name: 'Free drink', discountType: 'free_item', value: 0 },
      { name: '25% off', discountType: 'percent', value: 25 },
    ]
      .sort((a, b) => discountScore(b) - discountScore(a))
      .map((o) => o.name);
    expect(ranked).toEqual(['2 for 1', '£5 off a £15 order', '25% off', 'Free drink', '10% off', 'Free delivery']);
  });

  it('values £ off against the minimum order, or a £20 order without one, and caps it', () => {
    expect(discountScore({ discountType: 'fixed', value: 5 })).toBe(25);
    expect(discountScore({ discountType: 'fixed', value: 5, minOrder: 10 })).toBe(50);
    expect(discountScore({ discountType: 'fixed', value: 50, minOrder: 10 })).toBe(60);
  });

  it('ignores nonsense percentages and unknown kinds', () => {
    expect(discountScore({ discountType: 'percent', value: 500 })).toBe(0);
    expect(discountScore({ discountType: 'custom', value: 10 })).toBe(0);
  });
});
