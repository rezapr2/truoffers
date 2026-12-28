import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import mongoose from 'mongoose';
import request from 'supertest';
import { OffersController } from '../../src/offers/offers.controller';
import { OffersService } from '../../src/offers/offers.service';
import { Category, CategorySchema } from '../../src/schemas/category.schema';
import { testModels } from '../helpers/models';
import { connectTestMongo, disconnectTestMongo, resetTestMongo } from '../helpers/mongo';

// GET /offers: a takeaway that isn't public has no offers here, not even when it is asked for by its id
describe('the public offer list', () => {
  let businesses: any;
  let offers: any;
  let categories: any;
  let app: INestApplication;
  let pizza: any;
  let shop: any;
  let other: any;

  const offer = (businessId: unknown, title: string, fields: Record<string, unknown> = {}) =>
    offers.create({ businessId, title, displayLabel: '20% off', discountType: 'percent', value: 20, redemptionType: 'show_in_store', status: 'active', ...fields });
  const titles = async (query: Record<string, string> = {}) => {
    const { body } = await request(app.getHttpServer()).get('/offers').query(query).expect(200);
    return body.map((o: { title: string }) => o.title).sort();
  };

  beforeAll(async () => {
    await connectTestMongo();
    ({ businesses, offers } = testModels() as any);
    categories = mongoose.models[Category.name] ?? mongoose.model(Category.name, CategorySchema as any);
    const service = new (OffersService as any)(offers, businesses, undefined, undefined, categories, { live: async () => [] });
    const module = await Test.createTestingModule({ controllers: [OffersController], providers: [{ provide: OffersService, useValue: service }] }).compile();
    app = module.createNestApplication();
    await app.init();
  });
  beforeEach(async () => {
    await resetTestMongo();
    pizza = await categories.create({ name: 'Pizza', slug: 'pizza' });
    await categories.create({ name: 'Curry', slug: 'curry' });
    shop = await businesses.create({ name: 'Apna Pizza', slug: 'apna-pizza', postcode: 'B1 1AA', status: 'active', categories: [pizza._id] });
    other = await businesses.create({ name: 'Other', slug: 'other', postcode: 'B1 1AB', status: 'active', categories: [pizza._id] });
    await offer(shop._id, '20% off');
    await offer(shop._id, '2x Regular Pizzas');
    await offer(shop._id, 'Paused', { status: 'paused' });
    await offer(other._id, 'Someone else’s');
  });
  afterAll(async () => {
    await app.close();
    await disconnectTestMongo();
  });

  it("lists an active takeaway's live offers, and only its own", async () => {
    expect(await titles({ businessId: shop.id })).toEqual(['20% off', '2x Regular Pizzas']);
    expect(await titles()).toEqual(['20% off', '2x Regular Pizzas', 'Someone else’s']);
  });

  it.each(['unpublished', 'suspended', 'pending', 'closed', 'archived'])('lists nothing for a takeaway that is %s', async (status) => {
    await businesses.updateOne({ _id: shop._id }, { $set: { status } });
    expect(await titles({ businessId: shop.id })).toEqual([]);
    expect(await titles({ businessId: shop.id, category: 'pizza' })).toEqual([]);
    expect(await titles()).toEqual(['Someone else’s']);
  });

  it('keeps to the category when both are given', async () => {
    expect(await titles({ businessId: shop.id, category: 'pizza' })).toEqual(['20% off', '2x Regular Pizzas']);
    expect(await titles({ businessId: shop.id, category: 'curry' })).toEqual([]);
    expect(await titles({ businessId: shop.id, category: 'no-such-category' })).toEqual([]);
  });

  it('lists nothing for an id that is not a takeaway', async () => {
    expect(await titles({ businessId: 'not-an-id' })).toEqual([]);
    expect(await titles({ businessId: String(new mongoose.Types.ObjectId()) })).toEqual([]);
  });

  it('suggests only offers that can still be used beside another one', async () => {
    const [from] = await offers.find({ businessId: shop._id });
    const nearby = async () => {
      const { body } = await request(app.getHttpServer()).get(`/offers/${from.id}/nearby`).expect(200);
      return body.map((o: { title: string }) => o.title);
    };
    // Newer than the one that is on, so it would be the one shown
    await offer(other._id, 'All claimed', { maxRedemptions: 5, redemptionCount: 5 });
    expect(await nearby()).toEqual(['Someone else’s']);
    await offers.deleteOne({ title: 'Someone else’s' });
    expect(await nearby()).toEqual([]);
  });
});
