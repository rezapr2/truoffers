import mongoose from 'mongoose';
import { ADDRESS_CORRECTIONS, correctBadgeWording, correctEmailWording, correctRecords, TOWN_CORRECTIONS } from '../../src/scripts/record-corrections';
import { connectTestMongo, disconnectTestMongo, resetTestMongo } from '../helpers/mongo';

describe('correcting the live records found wrong', () => {
  const id = (hex: string) => new mongoose.Types.ObjectId(hex);
  const garlicBread = id('6a5f509824811ec91a7ccc12');
  const burgers = id('6a5f509824811ec91a7ccc10');
  const collection = id('6a5f509824811ec91a7ccc13');
  const bearwood = id('6b252f6cd5daad53512f909a');
  const spiceFusion = id('6b258b7a59890f227878d3f2');
  const db = () => mongoose.connection.db!;
  const offer = (_id: mongoose.Types.ObjectId) => db().collection('offers').findOne({ _id });
  const business = (_id: mongoose.Types.ObjectId) => db().collection('businesses').findOne({ _id });

  beforeAll(connectTestMongo);
  beforeEach(async () => {
    await resetTestMongo();
    // As the public API showed them: no days or hours, and both order types
    await db().collection('offers').insertMany([
      { _id: garlicBread, title: 'Free garlic bread on Tuesdays', slug: 'a', collection: true, delivery: true },
      { _id: burgers, title: '2 for 1 on all burgers Mon–Wed', slug: 'b', eligibleWeekdays: [], collection: true, delivery: true },
      { _id: collection, title: '10% off collection before 5pm', slug: 'c', collection: true, delivery: true },
    ]);
    await db().collection('businesses').insertMany([
      { _id: bearwood, name: 'Bearwood Pizza', slug: 'bearwood-pizza', town: 'Smethwick S' },
      { _id: spiceFusion, name: 'Spice Fusion', slug: 'spice-fusion', address: '31 Langley High St' },
    ]);
  });
  afterAll(disconnectTestMongo);

  it('gives each the days, hours, order types or town it was missing', async () => {
    expect(await correctRecords(db())).toBe(5);
    expect(await offer(garlicBread)).toMatchObject({ eligibleWeekdays: ['tue'], collection: true, delivery: true });
    expect(await offer(burgers)).toMatchObject({ eligibleWeekdays: ['mon', 'tue', 'wed'], collection: true, delivery: false, orderTypes: ['collection'] });
    expect(await offer(collection)).toMatchObject({ dailyStartTime: '11:30', dailyEndTime: '17:00', collection: true, delivery: false, orderTypes: ['collection'] });
    expect((await business(bearwood))?.town).toBe('Smethwick');
    expect((await business(spiceFusion))?.town).toBe('Oldbury');
    expect(await correctRecords(db())).toBe(0);
  });

  it('corrects the wrong addresses, once', async () => {
    const [chicken, stanley, santinos] = ['6b252f8cd5daad53512f913f', '6b1bc2081d9bbd18e3cc0fd4', '6b1aacffaa82a8a255491ea5'].map(id);
    await db().collection('businesses').updateOne({ _id: bearwood }, { $set: { address: '609 Bearwood Road, Smethwick S' } });
    await db().collection('businesses').insertMany([
      { _id: chicken, slug: 'uk-fried-chicken', address: '96 Weoley Castle Road, Birmingham Halal Food', town: 'Birmingham' },
      // Edited since
      { _id: stanley, slug: 'stanley-fish-bar', address: '20 Stanley Rd', town: 'Oldbury' },
      { _id: santinos, slug: 'santinos', address: 'Unit 9b Preimer Trading Estate, preimer trading estate, Darthmouth Middleway, Darthmouth Middleway', town: 'Darthmouth Middleway' },
    ]);
    expect(await correctRecords(db(), ADDRESS_CORRECTIONS)).toBe(3);
    expect((await business(bearwood))?.address).toBe('609 Bearwood Road');
    expect((await business(chicken))?.address).toBe('96 Weoley Castle Road');
    expect((await business(stanley))?.address).toBe('20 Stanley Rd');
    expect(await business(santinos)).toMatchObject({ address: 'Unit 9b Premier Trading Estate, Dartmouth Middleway', town: 'Birmingham' });
    expect(await correctRecords(db(), ADDRESS_CORRECTIONS)).toBe(0);
  });

  it('moves the two listed under their county to their town, unless edited since', async () => {
    const [marinos, krispyz] = ['6b33eeb48bb726395c54c0e2', '6b3538912f8ec8d60a869297'].map(id);
    await db().collection('businesses').insertMany([
      { _id: marinos, slug: 'pizza-marinos', address: '299A Alcester Road South, Kings Heath', town: 'West Midlands' },
      { _id: krispyz, slug: 'krispyz', address: '130 Hawthorn Road, Birmingham', town: 'Kingstanding' },
    ]);
    expect(await correctRecords(db(), TOWN_CORRECTIONS)).toBe(1);
    expect(await business(marinos)).toMatchObject({ address: '299A Alcester Road South, Kings Heath', town: 'Birmingham' });
    expect((await business(krispyz))?.town).toBe('Kingstanding');
    expect(await correctRecords(db(), TOWN_CORRECTIONS)).toBe(0);
  });

  it('leaves a record alone that was edited since', async () => {
    await db().collection('offers').updateOne({ _id: burgers }, { $set: { eligibleWeekdays: ['thu'] } });
    await db().collection('offers').updateOne({ _id: collection }, { $set: { title: '10% off collection' } });
    await db().collection('businesses').updateOne({ _id: bearwood }, { $set: { town: 'Bearwood' } });
    await db().collection('businesses').updateOne({ _id: spiceFusion }, { $set: { town: 'Halesowen' } });
    expect(await correctRecords(db())).toBe(1);
    expect(await offer(burgers)).toMatchObject({ eligibleWeekdays: ['thu'], delivery: true });
    expect((await offer(collection))?.dailyEndTime).toBeUndefined();
    expect((await business(bearwood))?.town).toBe('Bearwood');
    expect((await business(spiceFusion))?.town).toBe('Halesowen');
  });

  it('quotes the badge as it reads now, and keeps the rest of the text', async () => {
    const slug = 'how-truoffers-verifies-takeaways';
    const before = new Date('2026-10-07T07:10:00Z');
    const other = { question: 'Do I need an account?', answer: 'No.' };
    await db().collection('sitecontents').insertOne({ key: 'faqs', value: [other, { question: 'What does “✓ TruOffers verified” mean?', answer: 'Our team has checked. Edited.' }] });
    await db().collection('blogposts').insertMany([
      { slug, title: 'How TruOffers verifies takeaways', excerpt: 'What the “✓ TruOffers verified” badge means.', body: 'Edited.\n\n“✓ TruOffers verified” means checked.', updatedAt: before },
      { slug: 'another-post', excerpt: '', body: 'Nothing about it.', updatedAt: before },
    ]);
    expect(await correctBadgeWording(db())).toEqual({ questions: 1, posts: 1 });
    expect((await db().collection('sitecontents').findOne({ key: 'faqs' }))?.value).toEqual([other, { question: 'What does “✓ Verified” mean?', answer: 'Our team has checked. Edited.' }]);
    const post = await db().collection('blogposts').findOne({ slug });
    expect(post).toMatchObject({ title: 'How TruOffers verifies takeaways', excerpt: 'What the “✓ Verified” badge means.', body: 'Edited.\n\n“✓ Verified” means checked.' });
    expect(post?.updatedAt.getTime()).toBeGreaterThan(before.getTime());
    expect((await db().collection('blogposts').findOne({ slug: 'another-post' }))?.updatedAt).toEqual(before);
    expect(await correctBadgeWording(db())).toEqual({ questions: 0, posts: 0 });
  });

  it('names the badge as it reads now in an email an admin edited', async () => {
    await db().collection('emailtemplates').insertMany([
      { key: 'claim_approved', subject: '{{businessName}} is now TruOffers verified', body: 'Well done! Your listing shows the TruOffers verified badge.\n\n{{link}}', enabled: false },
      { key: 'claim_rejected', subject: 'Not TruOffers verified', body: 'Sorry.', enabled: true },
    ]);
    expect(await correctEmailWording(db())).toBe(1);
    expect(await db().collection('emailtemplates').findOne({ key: 'claim_approved' })).toMatchObject({
      subject: '{{businessName}} is now verified',
      body: 'Well done! Your listing shows the Verified badge.\n\n{{link}}',
      enabled: false,
    });
    expect((await db().collection('emailtemplates').findOne({ key: 'claim_rejected' }))?.subject).toBe('Not TruOffers verified');
    expect(await correctEmailWording(db())).toBe(0);
  });
});
