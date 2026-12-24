import { sameTakeaway } from '../../src/claims/same-takeaway';

const shop = { name: 'Bella Napoli', postcode: 'LS6 3HN', phone: '0113 496 0101' };

describe('sameTakeaway', () => {
  it.each([
    ['the same details', { ...shop }],
    ['another way of writing them', { name: 'BELLA NAPOLI Ltd', postcode: 'ls63hn', phone: '+44 113 496 0101' }],
    ['what it sells added to the name', { name: 'Bella Napoli Pizza & Kebab', postcode: 'LS6 3HN', phone: null }],
    ['a roughly similar name on the same line', { name: 'Napoli Bella of Headingley Leeds', postcode: 'LS6 3HN', phone: '01134960101' }],
  ])('accepts %s', (_name, other) => {
    expect(sameTakeaway(shop, other)).toBe(true);
  });

  it.each([
    ['another postcode', { ...shop, postcode: 'LS6 3HP' }],
    ['no postcode', { ...shop, postcode: null }],
    ['another shop at the postcode', { name: 'Golden Dragon', postcode: 'LS6 3HN', phone: '0113 496 0999' }],
    // One kitchen, two brands: each has its own listing, menu and deals
    ['another brand on the same line', { ...shop, name: 'Smash Burger Club' }],
    ['no name', { ...shop, name: null }],
  ])('refuses %s', (_name, other) => {
    expect(sameTakeaway(shop, other)).toBe(false);
  });
});
