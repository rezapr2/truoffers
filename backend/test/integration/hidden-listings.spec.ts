import mongoose from 'mongoose';
import { Category, CategorySchema } from '../../src/schemas/category.schema';
import { User, UserSchema } from '../../src/schemas/user.schema';
import { UsersService } from '../../src/users/users.module';
import { testModels } from '../helpers/models';
import { connectTestMongo, disconnectTestMongo, resetTestMongo } from '../helpers/mongo';

// A takeaway taken off the site is kept, but nobody sees it or its offers: not even a customer who saved them earlier
describe("a customer's saved list and hidden takeaways", () => {
  let businesses: any;
  let offers: any;
  let users: any;
  let service: UsersService;

  beforeAll(async () => {
    await connectTestMongo();
    ({ businesses, offers } = testModels() as any);
    if (!mongoose.models[Category.name]) mongoose.model(Category.name, CategorySchema as any);
    users = mongoose.models[User.name] ?? mongoose.model(User.name, UserSchema as any);
    service = new (UsersService as any)(users, businesses, offers);
  });
  beforeEach(resetTestMongo);
  afterAll(disconnectTestMongo);

  it.each(['unpublished', 'suspended', 'pending'])('leaves out the offers of a %s takeaway, and brings them back with it', async (status) => {
    const shop = (slug: string, postcode: string) => businesses.create({ name: slug, slug, postcode, status: 'active' });
    const offer = (businessId: unknown) =>
      offers.create({ businessId, title: '20% off', displayLabel: '20% off', discountType: 'percent', value: 20, redemptionType: 'show_in_store', status: 'active' });
    const [shown, hidden] = [await shop('shown', 'B1 1AA'), await shop('hidden', 'B1 1AB')];
    const [kept, gone] = [await offer(shown._id), await offer(hidden._id)];
    const user = await users.create({ name: 'Sam', email: 'sam@example.com', savedOffers: [kept.id, gone.id], followedBusinesses: [shown.id, hidden.id] });
    const saved = async () => {
      const list = await service.saved(user.id);
      return { offers: list.offers.map((o) => String(o._id)).sort(), businesses: list.businesses.map((b) => b.slug).sort() };
    };

    await businesses.updateOne({ _id: hidden._id }, { $set: { status } });
    expect(await saved()).toEqual({ offers: [kept.id], businesses: ['shown'] });

    await businesses.updateOne({ _id: hidden._id }, { $set: { status: 'active' } });
    expect(await saved()).toEqual({ offers: [kept.id, gone.id].sort(), businesses: ['hidden', 'shown'] });
  });

  it('gives a followed takeaway its logo and cuisines, the same on Account as on Following', async () => {
    const pizza = await mongoose.model(Category.name).create({ name: 'Pizza', slug: 'pizza' });
    const logoUrl = '/api/files/public/2026/12/logo.png';
    const shop = await businesses.create({ name: 'Bella', slug: 'bella', postcode: 'B1 1AA', status: 'active', logoUrl, categories: [pizza._id] });
    const user = await users.create({ name: 'Sam', email: 'sam@example.com', followedBusinesses: [shop.id] });

    const account = (await service.saved(user.id)).businesses;
    expect(account).toMatchObject([{ slug: 'bella', logoUrl, categories: [{ name: 'Pizza', slug: 'pizza' }] }]);
    expect(account).toEqual((await service.following(user.id)).businesses);
  });
});
