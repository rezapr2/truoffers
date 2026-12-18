import { addressFrom } from '../../../../src/scraper/extraction/business-extractor';

describe('the address in a line of text', () => {
  it('takes the town from before the postcode, passing over the country', () => {
    expect(addressFrom('27 Fixture Lane, Birmingham, B21 9ZZ')).toMatchObject({ address: '27 Fixture Lane, Birmingham', town: 'Birmingham', postcode: 'B21 9ZZ' });
    expect(addressFrom('27 Fixture Lane, Birmingham, England, B21 9ZZ')).toMatchObject({ address: '27 Fixture Lane, Birmingham, England', town: 'Birmingham' });
    // No town is better than a street, or a country, in its place.
    expect(addressFrom('High Street, England, B21 9ZZ')?.town).toBeUndefined();
    expect(addressFrom('27 Fixture Lane, B21 9ZZ')?.town).toBeUndefined();
  });
});
