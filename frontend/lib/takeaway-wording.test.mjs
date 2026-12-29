import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { aboutTakeaway, cuisinePageWording, fullAddress, postalAddress } from './takeaway-wording.ts';

const pizza = {
  name: 'Me 2 You Pizza',
  address: '1720 Bristol Road South, rednal,birmingham, Rednal, Rednal',
  town: 'Rednal',
  city: 'Birmingham',
  postcode: 'B45 9QD',
  categories: [{ name: 'Pizza' }, { name: 'Burgers' }, { name: 'Kebab' }],
};

describe('addresses', () => {
  const address = (address, town, postcode, city) => fullAddress({ address, town, postcode, city });

  it('says each part once, with capitals and the area before the city', () => {
    assert.equal(fullAddress(pizza), '1720 Bristol Road South, Rednal, Birmingham, B45 9QD');
    assert.equal(address('189 New Rd, rubery, Birmingham, Birmingham', 'Birmingham', 'B45 9JP', 'Birmingham'), '189 New Rd, Rubery, Birmingham, B45 9JP');
    assert.equal(address('99 Coventry Street, Digbeth', 'Digbeth', 'B5 5NY', 'Birmingham'), '99 Coventry Street, Digbeth, Birmingham, B5 5NY');
    assert.equal(address('Unit 9b Premier Trading Estate, premier trading estate', 'Birmingham', 'B7 4AT', 'Birmingham'), 'Unit 9b Premier Trading Estate, Birmingham, B7 4AT');
    assert.equal(address('12 HIGH STREET, stoke-on-trent', 'stoke-on-trent', 'ST1 1AA', 'Stoke-on-Trent'), '12 High Street, Stoke-on-Trent, ST1 1AA');
  });

  it('leaves a town out of the city it is not in', () => {
    assert.equal(address('83 Evesham Road, Redditch', 'Redditch', 'B97 4JX'), '83 Evesham Road, Redditch, B97 4JX');
    assert.equal(address('474 Bearwood Road, Bearwood', 'Bearwood', 'B66 4HA'), '474 Bearwood Road, Bearwood, B66 4HA');
  });

  it('takes out the town, postcode, county and country an address already has', () => {
    assert.equal(address('12 Otley Road Leeds LS6 3HN', 'Leeds', 'LS6 3HN', 'Leeds'), '12 Otley Road, Leeds, LS6 3HN');
    assert.equal(address('12 Otley Road, Leeds, ls63hn', 'Leeds', 'LS6 3HN', 'Leeds'), '12 Otley Road, Leeds, LS6 3HN');
    assert.equal(address('1 High Street, Birmingham, West Midlands, UK', 'Birmingham', 'B1 1AA', 'Birmingham'), '1 High Street, Birmingham, B1 1AA');
    assert.equal(address('5 Birmingham Road', 'Birmingham', 'B1 1AA', 'Birmingham'), '5 Birmingham Road, Birmingham, B1 1AA');
  });

  it('manages with what there is', () => {
    assert.equal(address(undefined, undefined, 'B1 1AA', 'Birmingham'), 'Birmingham, B1 1AA');
    assert.equal(address('130 Alcester Rd, ', 'Birmingham ', 'B13 8EE', 'Birmingham'), '130 Alcester Rd, Birmingham, B13 8EE');
    assert.equal(address('1 Grey Street', 'Newcastle', 'NE1 6EE', 'Newcastle upon Tyne'), '1 Grey Street, Newcastle, NE1 6EE');
    assert.equal(address('', '', 'ZZ1 1AA'), 'ZZ1 1AA');
  });

  // Offers near you and Following: their takeaway cards link to Google reviews by name and address
  it('manages without a postcode, which lists do not have', () => {
    assert.equal(fullAddress({ town: 'Digbeth' }), 'Digbeth');
    assert.equal(address('99 Coventry Street, Digbeth', 'Digbeth', undefined, 'Birmingham'), '99 Coventry Street, Digbeth, Birmingham');
    assert.equal(fullAddress({}), '');
  });

  it('gives search engines the city apart from the street', () => {
    assert.deepEqual(postalAddress(pizza), {
      '@type': 'PostalAddress',
      streetAddress: '1720 Bristol Road South, Rednal',
      addressLocality: 'Birmingham',
      postalCode: 'B45 9QD',
      addressCountry: 'GB',
    });
  });
});

describe('the intro', () => {
  const about = (fields) => aboutTakeaway({ ...pizza, ...fields });
  const kinds = (...names) => about({ categories: names.map((name) => ({ name })) }).replace(/^.* is (.*) in Rednal.*$/, '$1');

  it('names the cuisines, the area and the city', () => {
    assert.equal(about({}), 'Me 2 You Pizza is a pizza, burger and kebab takeaway in Rednal, Birmingham, offering delivery and collection.');
    assert.equal(
      about({ name: 'Slice', address: '3 Bloomsbury St, Nechells', town: 'Birmingham', categories: [{ name: 'Pizza' }] }),
      'Slice is a pizza takeaway in Nechells, Birmingham, offering delivery and collection.',
    );
  });

  it('takes only a place for the area', () => {
    const place = (address, town = 'Birmingham') => about({ address, town }).replace(/^.* in (.*), offering.*$/, '$1');
    assert.equal(place('32 Newtown, Newtown Shopping Centre'), 'Birmingham');
    assert.equal(place('96 Weoley Castle Road, Birmingham Halal Food'), 'Birmingham');
    assert.equal(place('The Old Bank, 40 High Street'), 'Birmingham');
    assert.equal(place('Unit 9b Premier Trading Estate', 'Dartmouth Middleway'), 'Birmingham');
  });

  it('says cuisines as they are said', () => {
    assert.equal(kinds('Indian'), 'an Indian takeaway');
    assert.equal(kinds('Fish & Chips'), 'a fish and chips takeaway');
    assert.equal(kinds('Desserts', 'Cakes', 'Ice Cream'), 'a dessert, cake and ice cream takeaway');
    assert.equal(kinds('BBQ', 'Fries', 'Groceries', 'Pies'), 'a BBQ, fries, grocery and pie takeaway');
    assert.equal(kinds(), 'a takeaway');
  });

  it('offers only what the takeaway does', () => {
    assert.match(about({ delivery: false }), /Birmingham, offering collection\.$/);
    assert.match(about({ delivery: false, collection: false }), /in Rednal, Birmingham\.$/);
  });
});

describe('cuisine pages', () => {
  const of = (cuisine, count = 9, withOffers = 6, offers = 14) => cuisinePageWording(cuisine, 'Birmingham', { count, withOffers, offers });

  it('names the cuisine as it is said before "takeaways"', () => {
    assert.equal(of('Pizza').title, 'Pizza Takeaways & Offers in Birmingham');
    assert.equal(of('Burgers').title, 'Burger Takeaways & Offers in Birmingham');
    assert.equal(of('Burgers').heading, 'Burger takeaways in Birmingham');
    assert.equal(of('Fish & Chips').heading, 'Fish & Chips takeaways in Birmingham');
    assert.equal(of('BBQ').heading, 'BBQ takeaways in Birmingham');
    assert.equal(
      of('Burgers').description,
      'Compare burger takeaways and offers in Birmingham. See deals, opening hours and ratings, then order direct. Free to use.',
    );
    assert.match(of('Indian').description, /^Compare Indian takeaways/);
  });

  it('gives its figures as they are', () => {
    assert.equal(of('Pizza').intro, 'TruOffers lists 9 pizza takeaways in Birmingham. 6 of them have a live offer right now, 14 offers in all. Order direct from the takeaway.');
    assert.match(of('Pizza', 5, 1, 1).intro, /5 pizza takeaways in Birmingham\. 1 of them has a live offer right now, 1 offer in all\./);
    assert.match(of('Pizza', 5, 5, 8).intro, /All of them have a live offer right now, 8 offers in all\./);
    assert.match(of('Pizza', 5, 0, 0).intro, /None has a live offer right now\./);
    assert.match(of('Pizza', 1, 1, 2).intro, /lists 1 pizza takeaway in Birmingham\. It has 2 live offers right now\./);
    assert.match(of('Pizza', 1, 0, 0).intro, /It has no live offer right now\./);
    assert.equal(of('Pizza', 0, 0, 0).intro, 'TruOffers lists no pizza takeaways in Birmingham right now.');
  });
});
