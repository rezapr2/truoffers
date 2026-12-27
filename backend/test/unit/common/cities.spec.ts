import { cityOf, citySlug } from '../../../src/common/cities';

describe('cityOf', () => {
  it('goes by the letters the postcode starts with', () => {
    expect(cityOf('B69', [])).toEqual({ name: 'Birmingham', slug: 'birmingham' });
    expect(cityOf('BS1', [])).toEqual({ name: 'Bristol', slug: 'bristol' });
    expect(cityOf('ST4', [])).toEqual({ name: 'Stoke-on-Trent', slug: 'stoke-on-trent' });
  });

  it('counts all of London as one city', () => {
    for (const district of ['E1', 'EC1A', 'SW9', 'W1D', 'CR0', 'HA1']) expect(cityOf(district, [])?.name).toBe('London');
  });

  it("puts an admin's choice for a district first", () => {
    const areas = [{ name: 'Redditch', slug: 'redditch', postcodeDistricts: ['B97', 'B98'] }];
    expect(cityOf('B97', areas)?.name).toBe('Redditch');
    expect(cityOf('B9', areas)?.name).toBe('Birmingham');
  });

  it('uses the name admins gave the same city', () => {
    expect(cityOf('NE4', [{ name: 'Newcastle', slug: 'newcastle upon tyne' }])).toEqual({ name: 'Newcastle', slug: 'newcastle-upon-tyne' });
  });

  it('gives none when there is no UK district to go by', () => {
    for (const district of [undefined, null, '', 'XX1', 'LEEDS']) expect(cityOf(district, [])).toBeUndefined();
  });

  it('reads a name the same way as its address', () => {
    expect(citySlug(' West  Bromwich ')).toBe('west-bromwich');
    expect(citySlug('Southend-on-Sea')).toBe('southend-on-sea');
  });
});
