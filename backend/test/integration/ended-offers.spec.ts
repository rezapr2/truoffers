import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import mongoose from 'mongoose';
import request from 'supertest';
import { OffersController } from '../../src/offers/offers.controller';
import { OffersJobs } from '../../src/offers/offers.jobs';
import { OffersService } from '../../src/offers/offers.service';
import { Category, CategorySchema } from '../../src/schemas/category.schema';
import { testModels } from '../helpers/models';
import { connectTestMongo, disconnectTestMongo, resetTestMongo } from '../helpers/mongo';

const HOUR = 3600_000;

// The page of an offer that is over says so and shows the takeaway's current ones (GET /offers/:id?ended=1)
describe('offers that have ended', () => {
  let businesses: any;
  let offers: any;
  let app: INestApplication;
  let jobs: OffersJobs;
  let shop: any;

  const offer = (fields: Record<string, unknown> = {}) =>
    offers.create({ businessId: shop._id, title: '20% off', displayLabel: '20% off', discountType: 'percent', value: 20, redemptionType: 'show_in_store', status: 'active', ...fields });
  const get = (id: unknown, query = '?ended=1') => request(app.getHttpServer()).get(`/offers/${id}${query}`);

  beforeAll(async () => {
    await connectTestMongo();
    ({ businesses, offers } = testModels() as any);
    const categories = mongoose.models[Category.name] ?? mongoose.model(Category.name, CategorySchema as any);
    const service = new (OffersService as any)(offers, businesses, undefined, undefined, categories, { live: async () => [] });
    jobs = new (OffersJobs as any)(offers, businesses);
    const module = await Test.createTestingModule({ controllers: [OffersController], providers: [{ provide: OffersService, useValue: service }] }).compile();
    app = module.createNestApplication();
    await app.init();
  });
  beforeEach(async () => {
    await resetTestMongo();
    shop = await businesses.create({ name: 'Apna Pizza', slug: 'apna-pizza', town: 'Birmingham', postcode: 'B1 1AA', status: 'active' });
  });
  afterAll(async () => {
    await app.close();
    await disconnectTestMongo();
  });

  it('says so, with the takeaway and its current offers, once the job has marked one expired', async () => {
    const endsAt = new Date(Date.now() - HOUR);
    const over = await offer({ title: 'Launch week', code: 'LAUNCH', endsAt });
    const current = await offer({ title: '2x Regular Pizzas' });
    await offer({ title: 'Paused', status: 'paused' });
    await offer({ title: 'All claimed', maxRedemptions: 5, redemptionCount: 5 });
    const other = await businesses.create({ name: 'Other', slug: 'other', postcode: 'B1 1AB', status: 'active' });
    await offer({ businessId: other._id, title: 'Someone else’s' });

    expect(await jobs.expireEnded()).toBe(1);
    expect((await offers.findById(over._id)).status).toBe('expired');

    const { body } = await get(`${over._id}-launch-week-apna-pizza`).expect(200);
    expect(body).toMatchObject({
      _id: over.id,
      availability: 'ended',
      title: 'Launch week',
      // What its title in search results is written from
      discountType: 'percent',
      value: 20,
      slug: 'launch-week-apna-pizza',
      endedAt: endsAt.toISOString(),
      business: { name: 'Apna Pizza', slug: 'apna-pizza', town: 'Birmingham' },
    });
    // Nothing left to redeem it with
    expect(body).not.toHaveProperty('code');
    expect(body.offers).toHaveLength(1);
    // What its card needs: the address of its page, and who runs it
    expect(body.offers[0]).toMatchObject({ _id: current.id, slug: '2x-regular-pizzas-apna-pizza', businessId: { name: 'Apna Pizza', slug: 'apna-pizza' } });
  });

  it('is still a 404 for the Android app, which shows that as "This offer has ended"', async () => {
    const over = await offer({ status: 'expired', endsAt: new Date(Date.now() - HOUR) });
    await get(over._id, '').expect(404);
  });

  it('has ended from its last moment, without waiting for the job', async () => {
    const over = await offer({ endsAt: new Date(Date.now() - 1000) });
    expect((await get(over._id).expect(200)).body).toMatchObject({ availability: 'ended', offers: [] });
    const claimed = await offer({ maxRedemptions: 5, redemptionCount: 5, endsAt: new Date(Date.now() + HOUR) });
    const { body } = await get(claimed._id).expect(200);
    expect(body.availability).toBe('ended');
    expect(body).not.toHaveProperty('endedAt');
  });

  it('gives the current address of a published offer, for links with an old one', async () => {
    const live = await offer({ title: 'Offer 2: 10% Off over £20.00 if delivery' });
    const { body } = await request(app.getHttpServer()).get(`/offers/${live._id}/slug`).expect(200);
    expect(body).toEqual({ slug: 'offer-2-10-off-over-20-if-delivery-apna-pizza' });
    // The page itself agrees, and leaves the menu's number for the offer out of its title
    expect((await get(live._id).expect(200)).body).toMatchObject({ slug: body.slug, title: '10% Off over £20.00 if delivery' });
    // Nothing about an offer that isn't public
    for (const status of ['pending', 'rejected', 'expired', 'removed']) await request(app.getHttpServer()).get(`/offers/${(await offer({ status }))._id}/slug`).expect(404);
    await request(app.getHttpServer()).get('/offers/not-an-id/slug').expect(404);
    await businesses.updateOne({ _id: shop._id }, { $set: { status: 'unpublished' } });
    await request(app.getHttpServer()).get(`/offers/${live._id}/slug`).expect(404);
  });

  it('leaves live and unpublished offers as they are', async () => {
    const live = await offer({ endsAt: new Date(Date.now() + HOUR) });
    const { body } = await get(live._id).expect(200);
    expect(body).toMatchObject({ _id: live.id, value: 20 });
    expect(body).not.toHaveProperty('availability');
    for (const status of ['draft', 'pending', 'scheduled', 'paused', 'rejected', 'removed', 'hidden_by_reports', 'expiry_review']) {
      await get((await offer({ status, endsAt: new Date(Date.now() - HOUR) }))._id).expect(404);
    }
    await get('not-an-id').expect(404);
    await get(new mongoose.Types.ObjectId()).expect(404);
  });

  it.each(['unpublished', 'suspended', 'closed'])('does not show a %s takeaway', async (status) => {
    const over = await offer({ status: 'expired', endsAt: new Date(Date.now() - HOUR) });
    await businesses.updateOne({ _id: shop._id }, { $set: { status } });
    await get(over._id).expect(404);
  });

  it('shows a Foodbell deal taken down there only if it was live and not in a moderator’s hands', async () => {
    const deal = (fields: Record<string, unknown>) =>
      offer({ status: 'expired', endsAt: new Date(Date.now() - HOUR), external: { provider: 'foodbell', id: String(Math.random()) }, ...fields });
    const publishedAt = new Date(Date.now() - 24 * HOUR);
    await get((await deal({ publishedAt }))._id).expect(200);
    await get((await deal({}))._id).expect(404);
    await get((await deal({ publishedAt, moderationFlags: ['banned_word:x'] }))._id).expect(404);
    await get((await deal({ publishedAt, rejectReasonCode: 'misleading' }))._id).expect(404);
    await get((await deal({ publishedAt, hiddenByReportsAt: new Date() }))._id).expect(404);
  });
});
