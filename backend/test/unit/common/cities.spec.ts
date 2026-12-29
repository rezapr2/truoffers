import { addressCity, cityOf, citySlug } from '../../../src/common/cities';

describe("the city in a listing's address", () => {
  it('is the one its district belongs to', () => {
    expect(addressCity({ town: 'Digbeth', postcodeArea: 'B5' })).toBe('Birmingham');
    expect(addressCity({ town: 'Rednal', postcodeArea: 'B45' })).toBe('Birmingham');
    expect(addressCity({ town: 'Birmingham', postcodeArea: 'B24' })).toBe('Birmingham');
    expect(addressCity({ town: 'Soho', postcodeArea: 'W1D' })).toBe('London');
    expect(addressCity({ postcodeArea: 'LS6' })).toBe('Leeds');
  });

  it('is none for a town of its own', () => {
    for (const [town, postcodeArea] of [['Redditch', 'B97'], ['West Bromwich', 'B70'], ['Oldbury', 'B62'], ['Whitby', 'YO21'], ['Croydon', 'CR0']]) {
      expect(addressCity({ town, postcodeArea })).toBeUndefined();
    }
  });

  it('is there when the listing says so itself', () => {
    expect(addressCity({ address: '1 High Street, Oldbury, birmingham', town: 'Oldbury', postcodeArea: 'B69' })).toBe('Birmingham');
    expect(addressCity({ address: '1 Birmingham Road', town: 'Oldbury', postcodeArea: 'B69' })).toBeUndefined();
  });

  it('is none without a UK district', () => {
    for (const postcodeArea of [undefined, '', 'XX1', 'LEEDS']) expect(addressCity({ town: 'Leeds', postcodeArea })).toBeUndefined();
  });
});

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
