import { JwtService } from '@nestjs/jwt';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import { Connection, Model, Types } from 'mongoose';
import * as QRCode from 'qrcode';
import sharp from 'sharp';
import request from 'supertest';
import { AddonsService } from '../../src/addons/addons.service';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { StripeService } from '../../src/billing/stripe.service';
import { deriveBusinessIdentity } from '../../src/common/business-identity';
import { BusinessMemberRole, BusinessStatus, DiscountType, OfferStatus, RedemptionType, Role, VerificationLevel } from '../../src/common/enums';
import { StorageService } from '../../src/platform/storage.service';
import { AddonKey, AddonOrder, AddonProduct } from '../../src/schemas/addon.schema';
import { Business } from '../../src/schemas/business.schema';
import { EmailLog } from '../../src/schemas/email.schema';
import { MenuItem } from '../../src/schemas/menu.schema';
import { Offer } from '../../src/schemas/offer.schema';
import { User } from '../../src/schemas/user.schema';

const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(200, 32)]);

/**
 * Done-for-you setup: a test takeaway orders it while it is off sale, the team drafts the page and offers, the owner asks
 * for a change and approves, and it is done when the QR poster is in the post. Nothing the team wrote shows before that.
 */
describe('done-for-you setup', () => {
  let app: NestExpressApplication;
  let http: Server;
  let businesses: Model<Business>;
  let offers: Model<Offer>;
  let orders: Model<AddonOrder>;
  let products: Model<AddonProduct>;
  let dishes: Model<MenuItem>;
  let emails: Model<EmailLog>;
  let storage: StorageService;
  let stripeMode: jest.SpyInstance;
  let photoFile: Buffer;

  const people = {
    admin: { _id: new Types.ObjectId(), role: Role.SUPER_ADMIN },
    staff: { _id: new Types.ObjectId(), role: Role.MODERATOR },
    owner: { _id: new Types.ObjectId(), role: Role.BUSINESS_OWNER },
    helper: { _id: new Types.ObjectId(), role: Role.BUSINESS_STAFF },
    rival: { _id: new Types.ObjectId(), role: Role.BUSINESS_OWNER },
  };
  type Who = keyof typeof people;
  const tokens = {} as Record<Who, string>;
  let ip = 0;
  const call = (method: 'get' | 'post' | 'patch' | 'delete', url: string, who: Who, body?: object) => {
    const req = request(http)[method](`/api${url}`).set('Authorization', `Bearer ${tokens[who]}`).set('X-Forwarded-For', `10.4.${Math.floor(++ip / 250)}.${ip % 250}`);
    return body ? req.send(body) : req;
  };

  let count = 0;
  const takeaway = (extra: Partial<Business> = {}) => {
    const name = `Setup Pizza ${++count}`;
    const postcode = `LS6 ${count % 10}AA`;
    return businesses.create({
      name,
      slug: name.toLowerCase().replace(/\s/g, '-'),
      address: '1 High Street',
      postcode,
      town: 'Leeds',
      status: BusinessStatus.ACTIVE,
      verificationLevel: VerificationLevel.VERIFIED,
      ownerId: people.owner._id,
      members: [
        { userId: people.owner._id, role: BusinessMemberRole.OWNER, addedAt: new Date() },
        { userId: people.helper._id, role: BusinessMemberRole.STAFF, addedAt: new Date() },
      ],
      location: { type: 'Point', coordinates: [-1.5734, 53.8188] },
      ...deriveBusinessIdentity({ name, postcode, phone: '0113 496 0001' }),
      ...extra,
    } as Business);
  };
  type Shop = { _id: Types.ObjectId; slug: string; name: string };

  const product = (values: object, who: Who = 'admin') => call('patch', `/admin/addons/products/${AddonKey.DONE_FOR_YOU}`, who, values);
  const upload = async (shop: Shop, kind: string, file: Buffer, name: string) =>
    (await call('post', `/businesses/${shop._id}/addons/files`, 'owner').field('kind', kind).attach('file', file, name).expect(201)).body._id as string;
  const form = { offersWanted: '2 for 1 on Tuesdays', deliveryAddress: '1 High Street, Leeds, LS6 1AA', contactPhone: '07400 123456', menuUrl: 'pizza.example/menu' };
  const place = (shop: Shop, body: object = form, who: Who = 'owner') => call('post', `/businesses/${shop._id}/addons/orders`, who, { productKey: AddonKey.DONE_FOR_YOU, ...body });
  const ordered = async (shop: Shop, body?: object) => (await place(shop, body).expect(201)).body.orderId as string;
  const detail = async (id: string) => (await call('get', `/addon-orders/${id}`, 'owner').expect(200)).body;
  const admin = (id: string, method: 'get' | 'post' | 'patch' | 'delete', path: string, body?: object) => call(method, `/admin/addons/orders/${id}${path}`, 'staff', body);
  const write = (id: string, title: string, extra: object = {}) =>
    admin(id, 'post', '/setup/offers', { title, discountType: DiscountType.PERCENT, value: 20, displayLabel: '20% off', redemptionType: RedemptionType.PHONE, ...extra });
  const publicPage = async (shop: Shop) => (await request(http).get(`/api/businesses/${shop.slug}`).set('X-Forwarded-For', '10.5.0.1').expect(200)).body;
  const subjects = async (since: Date) => (await emails.find({ template: 'addon_stage', to: 'owner@setup.test', createdAt: { $gte: since } }).sort({ createdAt: 1 }).lean()).map((e) => e.subject);

  beforeAll(async () => {
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true, logger: false }));
    const connection = app.get<Connection>(getConnectionToken());
    await connection.dropDatabase();
    await Promise.all(Object.values(connection.models).map((m) => m.syncIndexes()));
    await app.listen(0, '127.0.0.1');
    http = app.getHttpServer();
    const model = <T>(name: string) => app.get<Model<T>>(getModelToken(name), { strict: false });
    businesses = model(Business.name);
    offers = model(Offer.name);
    orders = model(AddonOrder.name);
    products = model(AddonProduct.name);
    dishes = model(MenuItem.name);
    emails = model(EmailLog.name);
    storage = app.get(StorageService, { strict: false });
    const jwt = app.get(JwtService, { strict: false });
    for (const [key, person] of Object.entries(people)) {
      const user = { ...person, name: key, email: `${key}@setup.test` };
      await model<User>(User.name).create({ ...user, emailVerifiedAt: new Date(), passwordHash: 'x' });
      tokens[key as Who] = jwt.sign({ sub: String(user._id), email: user.email, role: user.role, name: user.name });
    }
    stripeMode = jest.spyOn(app.get(StripeService, { strict: false }), 'mode');
    // A phone photo: lying on its side, and saying where it was taken
    photoFile = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#b5532a' } })
      .withExif({ IFD0: { Copyright: 'Phone owner' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '53/1 48/1 0/1' } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
  });

  beforeEach(() => stripeMode.mockResolvedValue('live'));

  afterAll(async () => {
    await app?.close();
    jest.restoreAllMocks();
  });

  it('is off sale until an admin switches it on with Stripe taking real payments, and its price can be changed', async () => {
    const shop = await takeaway();
    const offer = async () => (await call('get', `/businesses/${shop._id}/addons/setup`, 'owner').expect(200)).body;
    const { body } = await call('get', '/admin/addons/products', 'admin').expect(200);
    expect(body.products.find((p: { key: string }) => p.key === AddonKey.DONE_FOR_YOU)).toMatchObject({ price: 49, per: 'one-off', active: false });
    expect(await offer()).toMatchObject({ product: null, missing: ['photos', 'menu', 'hours', 'description', 'offers'], verified: true });
    await place(shop).expect(400);

    for (const mode of [null, 'test']) {
      stripeMode.mockResolvedValue(mode);
      expect((await product({ active: true }).expect(400)).body.code).toBe('stripe_needed');
    }
    stripeMode.mockResolvedValue('live');
    await product({ active: true }, 'staff').expect(403);
    await product({ active: true, price: 59 }).expect(200);
    expect(await offer()).toMatchObject({ product: { price: { amount: 59, vat: 11.8, total: 70.8 }, test: false }, address: `${shop.name}, 1 High Street, Leeds, LS6 1AA`, maxPhotos: 10, maxMenus: 5 });
    await call('get', `/businesses/${shop._id}/addons/setup`, 'helper').expect(403);
    // Stripe disconnected: nothing is given away
    stripeMode.mockResolvedValue(null);
    expect((await offer()).product).toBeNull();
    await place(shop).expect(400);
    stripeMode.mockResolvedValue('live');
    await product({ active: false, price: 49 }).expect(200);
  });

  it('comes off sale once when this version first starts, keeping the price and words an admin set', async () => {
    const [service, key] = [app.get(AddonsService, { strict: false }), { key: AddonKey.DONE_FOR_YOU }];
    await products.collection.updateOne(key, { $set: { active: true, price: 55, description: 'We add your photos, menu and first offers for you, and post a printed QR poster to your shop.' }, $unset: { testBusinessIds: 1 } });
    await service.onModuleInit();
    expect(await products.findOne(key).lean()).toMatchObject({ active: false, price: 55, description: expect.stringContaining('opening hours'), testBusinessIds: [] });
    await products.updateOne(key, { $set: { active: true, price: 49 } });
    await service.onModuleInit();
    expect((await products.findOne(key).lean())!.active).toBe(true);
    await products.updateOne(key, { $set: { active: false } });
  });

  it('goes from a test order through every status to approved, posted and done', async () => {
    const start = new Date();
    const shop = await takeaway({ description: 'Pizza', photos: ['https://img.example/old.jpg'] });
    // As on the site today: off sale, and Stripe not connected
    stripeMode.mockResolvedValue(null);
    await product({ testBusinessIds: [String(shop._id)] }).expect(200);
    const files = [await upload(shop, 'photo', photoFile, 'oven.jpg'), await upload(shop, 'photo', photoFile, 'shop.jpg')];
    const menu = await upload(shop, 'menu', PDF, 'menu.pdf');
    const res = await place(shop, { ...form, menuUrl: undefined, photoIds: files, menuIds: [menu], brief: 'Closed on Mondays' }).expect(201);
    expect(res.body.mode).toBe('test');
    const id = res.body.orderId as string;
    expect(await detail(id)).toMatchObject({ status: 'new', test: true, offersWanted: form.offersWanted, deliveryAddress: form.deliveryAddress, files: [{ kind: 'photo' }, { kind: 'photo' }, { kind: 'menu', mime: 'application/pdf' }] });
    // Asked for once at a time, and not by someone off the test list
    await place(shop).expect(409);
    await place(await takeaway()).expect(400);

    // The team's queue and screen
    const queue = (await call('get', '/admin/addons/orders', 'staff').query({ kind: 'work', status: 'new', businessId: String(shop._id) }).expect(200)).body.items;
    expect(queue).toMatchObject([{ _id: id, offersWanted: form.offersWanted, deliveryAddress: form.deliveryAddress, files: [{}, {}, {}] }]);
    await call('get', `/admin/addons/orders/${id}/setup`, 'owner').expect(403);
    const work = (await admin(id, 'get', '/setup').expect(200)).body;
    expect(work).toMatchObject({ draft: {}, plan: { name: 'Free', maxPhotos: 5, room: 2 }, business: { description: 'Pizza' }, menu: { dishes: 0, foodbell: false } });

    // Something is missing: they are asked, and answer
    await admin(id, 'post', '/ask', { text: 'What time do you close on Fridays?' }).expect(201);
    expect(await detail(id)).toMatchObject({ status: 'waiting_for_owner', messages: [{ from: 'team', text: 'What time do you close on Fridays?' }] });
    await call('post', `/addon-orders/${id}/reply`, 'helper', { text: 'Midnight' }).expect(403);
    await call('post', `/addon-orders/${id}/reply`, 'owner', { text: ' ' }).expect(400);
    const overview = async () => (await call('get', '/admin/overview', 'staff').expect(200)).body.queues.addonsWaiting as number;
    const waiting = await overview();
    expect((await call('post', `/addon-orders/${id}/reply`, 'owner', { text: 'Midnight' }).expect(201)).body).toMatchObject({ status: 'in_progress', ownerSent: 'reply' });
    expect(await overview()).toBe(waiting + 1);

    // Their photo, turned the right way up, smaller, and without where it was taken
    const { url } = (await admin(id, 'post', '/setup/files', { fileId: files[0] }).expect(201)).body;
    const copy = (await storage.read(storage.keyFromUrl(url)!)).buffer;
    expect(await sharp(copy).metadata()).toMatchObject({ format: 'jpeg', width: 1600, height: 2400 });
    expect((await sharp(copy).metadata()).exif).toBeUndefined();
    // Used again, it is the same copy
    expect((await admin(id, 'post', '/setup/files', { fileId: files[0] }).expect(201)).body.url).toBe(url);
    const menuPdfUrl = (await admin(id, 'post', '/setup/files', { fileId: menu }).expect(201)).body.url;
    const hours = { monday: 'Closed', tuesday: '17:00–23:00', friday: '5pm - midnight' };
    const page = { description: 'Wood-fired pizza in Leeds', openingHours: hours, photos: ['https://img.example/old.jpg', url], menuPdfUrl, menu: [{ section: 'Pizzas', name: 'Margherita', price: 8.5 }, { section: 'Pizzas', name: 'Diavola', description: 'Hot salami', price: 10 }] };
    await admin(id, 'patch', '/setup', { ...page, openingHours: { monday: 'when we feel like it' } }).expect(400);
    await admin(id, 'patch', '/setup', { ...page, photos: Array.from({ length: 6 }, (_, i) => `https://img.example/${i}.jpg`) }).expect(400);
    const saved = (await admin(id, 'patch', '/setup', page).expect(200)).body;
    expect(saved.draft).toMatchObject({ description: page.description, photos: page.photos, menu: [{ name: 'Margherita' }, { name: 'Diavola', description: 'Hot salami' }] });
    // Saved again, the dishes stay the same ones
    const again = (await admin(id, 'patch', '/setup', { ...page, menu: saved.draft.menu }).expect(200)).body;
    expect(again.draft.menu).toEqual(saved.draft.menu);

    // As many offers as their plan has room for
    await write(id, 'Twenty percent off Tuesdays').expect(201);
    const second = (await write(id, 'Free garlic bread').expect(201)).body;
    expect(second.offers).toMatchObject([{ status: 'draft' }, { status: 'draft' }]);
    expect((await write(id, 'One too many').expect(400)).body.code).toBe('plan_limit');

    // Nothing shows yet: not to the public, and not to the owner while we are still writing
    const before = await publicPage(shop);
    expect(JSON.stringify(before)).not.toMatch(/Wood-fired|Margherita|Twenty percent/);
    expect(await detail(id)).toMatchObject({ offers: [] });
    expect((await detail(id)).page).toBeUndefined();
    const overviewPage = await call('get', `/businesses/${shop._id}/addons`, 'owner').expect(200);
    expect(JSON.stringify(overviewPage.body)).not.toContain('Wood-fired');
    await call('post', `/addon-orders/${id}/setup/approve`, 'owner', { readyAt: new Date().toISOString() }).expect(409);

    await admin(id, 'post', '/setup/send', { note: 'Check the Friday hours' }).expect(201);
    const first = await detail(id);
    expect(first).toMatchObject({ status: 'ready_to_check', page: { description: page.description, menu: [{ name: 'Margherita' }, {}] }, offers: [{ title: 'Twenty percent off Tuesdays' }, {}], messages: [{}, {}, { from: 'team', text: 'Check the Friday hours' }] });
    // What they are checking doesn't change under them
    await admin(id, 'patch', '/setup', page).expect(409);
    await write(id, 'Another').expect(409);
    expect((await publicPage(shop)).business.description).toBe('Pizza');

    // They want something different, more than once if they like
    await call('post', `/addon-orders/${id}/setup/changes`, 'owner', { readyAt: first.readyAt, text: 'Say we deliver' }).expect(201);
    await call('post', `/addon-orders/${id}/setup/approve`, 'owner', { readyAt: first.readyAt }).expect(409);
    await admin(id, 'patch', '/setup', { ...page, description: 'Wood-fired pizza in Leeds. We deliver.' }).expect(200);
    await admin(id, 'post', '/setup/send', {}).expect(201);
    const next = await detail(id);
    // An older version of the screen can't approve what it didn't show
    await call('post', `/addon-orders/${id}/setup/approve`, 'owner', { readyAt: first.readyAt }).expect(409);
    await call('post', `/addon-orders/${id}/setup/approve`, 'rival', { readyAt: next.readyAt }).expect(403);
    await call('post', `/addon-orders/${id}/setup/approve`, 'helper', { readyAt: next.readyAt }).expect(403);

    // Approved: it is live, offers too, though the Free plan's own offers wait for a moderator
    const approved = (await call('post', `/addon-orders/${id}/setup/approve`, 'owner', { readyAt: next.readyAt }).expect(201)).body;
    expect(approved).toMatchObject({ status: 'in_progress', ownerSent: 'approval', ownerApprovedAt: expect.any(String), offers: [{ status: 'active' }, { status: 'active' }] });
    expect(approved.offers[0].notLive).toBeUndefined();
    const live = await publicPage(shop);
    expect(live).toMatchObject({ business: { description: 'Wood-fired pizza in Leeds. We deliver.', photos: page.photos, menuPdfUrl }, offers: [{}, {}], menu: [{ name: 'Margherita' }, { name: 'Diavola' }] });
    expect((await businesses.findById(shop._id).lean())!.openingHours).toMatchObject({ monday: 'Closed', tuesday: '17:00–23:00', friday: '17:00–00:00' });
    expect(await dishes.find({ businessId: shop._id }).sort({ sortOrder: 1 }).lean()).toMatchObject([{ name: 'Margherita', price: 8.5, section: 'Pizzas' }, { name: 'Diavola', price: 10 }]);
    await call('post', `/addon-orders/${id}/setup/approve`, 'owner', { readyAt: next.readyAt }).expect(409);
    await admin(id, 'patch', '/setup', page).expect(409);

    // The poster opens the takeaway's page, and a scan is counted
    const png = await request(http).get(`/api/qr/business/${shop.slug}.png`).query({ src: 'poster', size: 1024 }).expect(200).expect('Content-Type', 'image/png').expect('Cross-Origin-Resource-Policy', 'cross-origin');
    const site = process.env.FRONTEND_URL?.split(',')[0] || 'http://localhost:3000';
    expect((png.body as Buffer).equals(await QRCode.toBuffer(`${site}/takeaway/${shop.slug}?src=poster`, { type: 'png', width: 1024, margin: 2, color: { dark: '#1a1a1a', light: '#ffffff' } }))).toBe(true);
    const closed = (await admin(id, 'post', '/setup/poster-sent').expect(201)).body;
    expect(closed.order).toMatchObject({ status: 'done', posterSentAt: expect.any(String) });
    await admin(id, 'post', '/setup/poster-sent').expect(400);
    const scan = (source: string) => request(http).post('/api/events').set('User-Agent', 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)').send({ eventName: 'qr_scan', businessId: String(shop._id), metadata: { source } }).expect(201);
    await scan('poster');
    await scan('qr');
    expect(await detail(id)).toMatchObject({ status: 'done', posterScans: 1 });

    // An email at every stage
    expect(await subjects(start)).toEqual(
      ['we’ve got your order', 'we need something from you', 'we’ve got your answer', 'ready to check', 'we’re making your changes', 'ready to check', 'your page is live', 'all done'].map((stage) => `Your done-for-you setup: ${stage}`),
    );
    const last = (await emails.findOne({ template: 'addon_stage', subject: /all done/ }).sort({ createdAt: -1 }).lean())!;
    expect(last.to).toBe('owner@setup.test');
    await product({ testBusinessIds: [] }).expect(200);
  });

  describe('ordering', () => {
    beforeAll(() => products.updateOne({ key: AddonKey.DONE_FOR_YOU }, { $set: { active: true } }));

    it('needs a menu, the offers they want, an address and a phone number', async () => {
      const shop = await takeaway();
      const refused = async (body: object, message: RegExp) => expect((await place(shop, { ...form, ...body })).body.message).toMatch(message);
      await refused({ menuUrl: '' }, /Upload your menu/);
      await refused({ menuUrl: 'our menu' }, /not a valid web address/);
      await refused({ offersWanted: ' ' }, /which offers/);
      await refused({ deliveryAddress: '' }, /address to post/);
      await refused({ contactPhone: '' }, /best number/);
      await refused({ contactPhone: '12' }, /UK phone number/);
      expect(await orders.countDocuments({ businessId: shop._id })).toBe(0);
      const unverified = await takeaway({ verificationLevel: VerificationLevel.CLAIM_PENDING });
      expect((await place(unverified).expect(403)).body.code).toBe('not_verified');
      await place(shop, form, 'helper').expect(403);
      const id = await ordered(shop);
      expect(await detail(id)).toMatchObject({ menuUrl: 'https://pizza.example/menu' });
      expect((await call('get', `/businesses/${shop._id}/addons/setup`, 'owner').expect(200)).body.order).toMatchObject({ _id: id, status: 'new' });
    });
  });

  it('still sends an offer over the discount limit to a moderator, and keeps one a full plan has no room for as a draft', async () => {
    const shop = await takeaway();
    const id = await ordered(shop);
    await write(id, 'Ninety off', { value: 90, displayLabel: '90% off' }).expect(201);
    await write(id, 'Ten off').expect(201);
    // The order started when the team began writing
    expect((await detail(id)).status).toBe('in_progress');
    await admin(id, 'post', '/setup/send', {}).expect(201);
    // Meanwhile the owner posts one of their own
    await offers.create({ businessId: shop._id, title: 'Mine', discountType: DiscountType.PERCENT, value: 5, displayLabel: '5% off', redemptionType: RedemptionType.PHONE, status: OfferStatus.ACTIVE, contentFingerprint: 'mine' });
    const { readyAt } = await detail(id);
    const { body } = await call('post', `/addon-orders/${id}/setup/approve`, 'owner', { readyAt }).expect(201);
    expect(body.offers).toMatchObject([
      { title: 'Ninety off', status: 'pending', notLive: expect.stringContaining('last check') },
      { title: 'Ten off', status: 'draft', notLive: expect.stringContaining('no room') },
    ]);
    const mail = (await emails.findOne({ template: 'addon_stage', subject: /page is live/ }).sort({ createdAt: -1 }).lean())!;
    expect(mail).toBeTruthy();
    // An offer the owner changed after we sent it gets the Free plan's own look
    const other = await takeaway();
    const second = await ordered(other);
    const draft = (await write(second, 'Ours').expect(201)).body.offers[0]._id;
    await admin(second, 'post', '/setup/send', {}).expect(201);
    await call('patch', `/offers/${draft}`, 'owner', { title: 'Theirs now', discountType: DiscountType.PERCENT, redemptionType: RedemptionType.PHONE }).expect(200);
    expect((await call('post', `/addon-orders/${second}/setup/approve`, 'owner', { readyAt: (await detail(second)).readyAt }).expect(201)).body.offers).toMatchObject([{ title: 'Theirs now', status: 'pending' }]);
  });

  it('can be approved again when putting it live fails half way, without adding dishes twice', async () => {
    const shop = await takeaway();
    const id = await ordered(shop);
    await admin(id, 'patch', '/setup', { description: 'New words', menu: [{ name: 'Calzone', price: 9 }] }).expect(200);
    await write(id, 'Offer to fail').expect(201);
    await admin(id, 'post', '/setup/send', {}).expect(201);
    const { readyAt } = await detail(id);
    const approve = () => call('post', `/addon-orders/${id}/setup/approve`, 'owner', { readyAt });
    const save = jest.spyOn(offers.prototype as { save: () => Promise<unknown> }, 'save').mockRejectedValueOnce(new Error('database went away'));
    await approve().expect(500);
    save.mockRestore();
    expect(await detail(id)).toMatchObject({ status: 'ready_to_check' });
    // Two taps at once: one approval
    const taps = await Promise.all([approve(), approve()]);
    expect(taps.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await dishes.countDocuments({ businessId: shop._id })).toBe(1);
    expect(await offers.countDocuments({ businessId: shop._id, status: OfferStatus.ACTIVE })).toBe(1);
  });

  it('is done at the approval when the poster was posted first, and can be closed without one', async () => {
    const shop = await takeaway();
    const id = await ordered(shop);
    await admin(id, 'post', '/setup/send', {}).expect(400);
    await admin(id, 'patch', '/setup', { description: 'Words' }).expect(200);
    expect((await admin(id, 'post', '/setup/poster-sent').expect(201)).body.order).toMatchObject({ status: 'in_progress', posterSentAt: expect.any(String) });
    await admin(id, 'post', '/setup/send', {}).expect(201);
    // Taken back to put something right, then sent again
    await call('patch', `/admin/addons/orders/${id}`, 'staff', { status: 'in_progress' }).expect(200);
    await admin(id, 'post', '/setup/send', {}).expect(201);
    expect((await call('post', `/addon-orders/${id}/setup/approve`, 'owner', { readyAt: (await detail(id)).readyAt }).expect(201)).body.status).toBe('done');

    const other = await takeaway();
    const second = await ordered(other);
    const offer = (await write(second, 'Never approved').expect(201)).body.offers[0];
    await admin(second, 'patch', '/setup', { description: 'Never approved either' }).expect(200);
    const gone = (await write(second, 'Removed again').expect(201)).body.offers[1];
    expect((await admin(second, 'delete', `/setup/offers/${gone._id}`).expect(200)).body.offers).toHaveLength(1);
    expect(await offers.exists({ _id: gone._id })).toBeNull();
    await admin(second, 'post', '/setup/send', {}).expect(201);
    await call('patch', `/admin/addons/orders/${second}`, 'staff', { status: 'done' }).expect(200);
    expect((await businesses.findById(other._id).lean())!.description).toBeUndefined();
    expect((await offers.findById(offer._id).lean())!.status).toBe('draft');
  });
});
