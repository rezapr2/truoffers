import { Test } from '@nestjs/testing';
import { DateTime } from 'luxon';
import mongoose from 'mongoose';
import request from 'supertest';
import { BusinessesController } from '../../src/businesses/businesses.controller';
import { BusinessesService, townPattern } from '../../src/businesses/businesses.service';
import { IS_PUBLIC_KEY } from '../../src/common/decorators';
import { MenuItem, MenuItemSchema } from '../../src/schemas/menu.schema';
import { Category, CategorySchema } from '../../src/schemas/category.schema';
import { Area, AreaSchema } from '../../src/schemas/taxonomy.schema';
import { testModels } from '../helpers/models';
import { connectTestMongo, disconnectTestMongo, resetTestMongo } from '../helpers/mongo';

// What search engines are given: the sitemap feed, the towns that link to each takeaway, and the takeaway itself
describe('listings for search engines', () => {
  let businesses: any;
  let offers: any;
  let areas: any;
  let service: BusinessesService;
  let n = 0;

  const listing = (fields: Record<string, unknown> = {}) => {
    n += 1;
    return businesses.create({ name: `Shop ${n}`, slug: `shop-${n}`, postcode: 'B1 1AA', status: 'active', ...fields });
  };
  const offer = (businessId: unknown, fields: Record<string, unknown> = {}) =>
    offers.create({ businessId, title: '20% off', displayLabel: '20% off', discountType: 'percent', value: 20, redemptionType: 'show_in_store', status: 'active', ...fields });

  beforeAll(async () => {
    await connectTestMongo();
    ({ businesses, offers } = testModels() as any);
    if (!mongoose.models[Category.name]) mongoose.model(Category.name, CategorySchema as any);
    const menu = mongoose.models[MenuItem.name] ?? mongoose.model(MenuItem.name, MenuItemSchema as any);
    areas = mongoose.models[Area.name] ?? mongoose.model(Area.name, AreaSchema as any);
    const deps: unknown[] = [businesses, undefined, menu, offers];
    deps[8] = areas;
    // Its last one: no takeaway is boosted here
    deps[BusinessesService.length - 1] = { live: async () => [] };
    service = new (BusinessesService as any)(...deps);
  });
  beforeEach(resetTestMongo);
  afterAll(disconnectTestMongo);

  it('serves the feed at /businesses/sitemap, not as a takeaway called "sitemap"', async () => {
    await listing({ slug: 'apna-pizza' });
    const module = await Test.createTestingModule({ controllers: [BusinessesController], providers: [{ provide: BusinessesService, useValue: service }] }).compile();
    const app = module.createNestApplication();
    await app.init();
    const feed = await request(app.getHttpServer()).get('/businesses/sitemap').expect(200);
    expect(feed.body.businesses).toEqual([{ slug: 'apna-pizza', updatedAt: expect.any(String) }]);
    await app.close();
    // No sign-in, like the other public lists
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, BusinessesController.prototype.sitemap)).toBe(true);
  });

  it('lists every public takeaway, past the 50 the directory gives at a time', async () => {
    for (let i = 0; i < 60; i++) await listing();
    await listing({ slug: 'gone', status: 'suspended' });
    const { businesses: listed } = await service.sitemap();
    expect(listed).toHaveLength(60);
    expect(listed.map((b) => b.slug)).not.toContain('gone');
  });

  it('lists live offers only, and dates a takeaway by its newest one', async () => {
    const shop = await listing({ name: 'Apna Pizza', slug: 'apna-pizza' });
    const hidden = await listing({ status: 'suspended' });
    const published = new Date(Date.now() + 60_000);
    const live = await offer(shop._id, { title: '2x Regular Pizzas', publishedAt: published });
    await offer(shop._id, { title: 'Paused', status: 'paused' });
    await offer(shop._id, { title: 'Ended', endsAt: new Date(Date.now() - 1000) });
    await offer(hidden._id);
    const feed = await service.sitemap();
    expect(feed.offers).toEqual([{ _id: live._id, slug: '2x-regular-pizzas-apna-pizza', updatedAt: published }]);
    expect(feed.businesses).toEqual([{ slug: 'apna-pizza', updatedAt: published }]);
  });

  it('drops an offer once it can no longer be used, before the job marks it expired', async () => {
    const shop = await listing();
    const kept = await offer(shop._id, { title: 'Still on', endsAt: new Date(Date.now() + 60_000) });
    await offer(shop._id, { title: 'All claimed', maxRedemptions: 5, redemptionCount: 5 });
    // Its end date is an hour away, but the only day it runs on was days ago
    const threeDaysAgo = DateTime.now().setZone('Europe/London').minus({ days: 3 }).setLocale('en-GB').toFormat('ccc').toLowerCase();
    await offer(shop._id, { title: 'Last day gone', endsAt: new Date(Date.now() + 3600_000), eligibleWeekdays: [threeDaysAgo] });
    expect((await service.sitemap()).offers.map((o) => String(o._id))).toEqual([kept.id]);
  });

  it("gives a takeaway's offers the address their own page uses", async () => {
    const shop = await listing({ name: 'Apna Pizza', slug: 'apna-pizza' });
    await offer(shop._id, { title: '2x Regular Pizzas' });
    expect((await service.findBySlug('apna-pizza')).offers[0].slug).toBe('2x-regular-pizzas-apna-pizza');
  });

  it('counts one town however it was typed', async () => {
    for (const town of ['Birmingham', 'Birmingham', 'birmingham', 'Leeds', undefined]) await listing({ town });
    // Saved before the field was trimmed
    const old = await listing();
    await businesses.collection.updateOne({ _id: old._id }, { $set: { town: 'Birmingham ' } });
    expect(await service.towns()).toEqual([
      { town: 'Birmingham', count: 4, offers: 0 },
      { town: 'Leeds', count: 1, offers: 0 },
    ]);
    expect((await service.list({ town: 'birmingham' })).total).toBe(4);
  });

  // The website's footer links to the ones with offers
  it('says how many live offers each town and city has, from public takeaways only', async () => {
    const at = (postcode: string, town: string, activeOfferCount: number, status = 'active') =>
      listing({ postcode, postcodeArea: postcode.split(' ')[0], town, activeOfferCount, status });
    await at('B1 1AA', 'Birmingham', 2);
    await at('B1 1AB', 'birmingham', 1);
    await at('B68 0DY', 'Oldbury', 3);
    await at('M14 5TQ', 'Manchester', 0);
    await at('LS6 3HN', 'Leeds', 1);
    await at('LS6 3HP', 'Leeds', 4, 'unpublished');
    expect(await service.towns()).toEqual([
      { town: 'Birmingham', count: 2, offers: 3 },
      { town: 'Leeds', count: 1, offers: 1 },
      { town: 'Manchester', count: 1, offers: 0 },
      { town: 'Oldbury', count: 1, offers: 3 },
    ]);
    // Oldbury's are Birmingham's too: its page lists every takeaway with its postcodes
    expect(await service.cities()).toEqual([
      { name: 'Birmingham', slug: 'birmingham', count: 3, offers: 6 },
      { name: 'Leeds', slug: 'leeds', count: 1, offers: 1 },
      { name: 'Manchester', slug: 'manchester', count: 1, offers: 0 },
    ]);
    // A town's page asks this way, and is noindex at 0: it must agree with the figures the sitemap goes by
    const withOffers = async (town: string) => (await service.list({ town, hasOffers: true, limit: 1 })).total;
    for (const { slug, offers: live } of await service.cities()) expect([slug, (await withOffers(slug)) > 0]).toEqual([slug, live > 0]);
    expect(await withOffers('oldbury')).toBe(1);
    expect(await withOffers('nowhere')).toBe(0);
    await businesses.updateOne({ town: 'Manchester' }, { $set: { activeOfferCount: 1 } });
    expect(await withOffers('manchester')).toBe(1);
  });

  it('lists a takeaway under the city its postcode is in, whatever its address calls the place', async () => {
    const at = (postcode: string, town?: string) => listing({ postcode, postcodeArea: postcode.split(' ')[0], town });
    await at('B1 1AA', 'Birmingham');
    await at('B5 5NY', 'Digbeth');
    await at('B68 0DY', 'Oldbury');
    await at('B7 4AT', 'Darthmouth Middleway');
    await at('B62 9DJ');
    await at('LS6 3HN', 'Leeds');
    await at('YO21 3PR', 'Whitby');
    await at('YO1 7HH', 'York');
    await listing({ postcode: 'M14 5TQ', postcodeArea: 'M14', town: 'Manchester', status: 'suspended' });
    await areas.create([
      { name: 'Birmingham', slug: 'birmingham', postcodeDistricts: ['B5', 'B12'] },
      { name: 'Whitby', slug: 'whitby', postcodeDistricts: ['YO21'] },
      // Hidden by an admin: not a city of its own
      { name: 'Headingley', slug: 'headingley', postcodeDistricts: ['LS6'], active: false },
    ]);
    const cities = await service.cities();
    expect(cities).toEqual([
      { name: 'Birmingham', slug: 'birmingham', count: 5, offers: 0 },
      { name: 'Leeds', slug: 'leeds', count: 1, offers: 0 },
      { name: 'Whitby', slug: 'whitby', count: 1, offers: 0 },
      { name: 'York', slug: 'york', count: 1, offers: 0 },
    ]);
    // Each city's page has as many as its link says
    for (const { name, slug, count } of cities) expect(await service.list({ town: slug })).toMatchObject({ total: count, city: name });
    // A town inside a city keeps its own page
    const oldbury = await service.list({ town: 'oldbury' });
    expect(oldbury.total).toBe(1);
    expect(oldbury).not.toHaveProperty('city');
  });

  it('finds towns by the hyphenated name in their address', () => {
    expect('West Bromwich').toMatch(townPattern('west-bromwich'));
    expect('Stoke-on-Trent').toMatch(townPattern('stoke-on-trent'));
    expect('Stoke on Trent').toMatch(townPattern('Stoke-on-Trent'));
    expect('Birmingham ').toMatch(townPattern('birmingham'));
    expect('West Bromwich').not.toMatch(townPattern('bromwich'));
    expect('St. Helens').toMatch(townPattern('st.-helens'));
  });
});
