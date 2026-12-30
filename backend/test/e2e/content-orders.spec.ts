import { JwtService } from '@nestjs/jwt';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { existsSync } from 'node:fs';
import type { Server } from 'node:http';
import path from 'node:path';
import { Connection, Model, Types } from 'mongoose';
import type Stripe from 'stripe';
import request from 'supertest';
import { AddonFilesService } from '../../src/addons/addon-files.service';
import { AddonsService } from '../../src/addons/addons.service';
import { RIGHTS_WORDING, SOCIAL_WORDING } from '../../src/addons/content-orders.service';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { StripeService } from '../../src/billing/stripe.service';
import { deriveBusinessIdentity } from '../../src/common/business-identity';
import { BusinessMemberRole, BusinessStatus, DiscountType, OfferStatus, RedemptionType, Role, VerificationLevel } from '../../src/common/enums';
import { StorageService } from '../../src/platform/storage.service';
import { AddonFile, AddonKey, AddonOrder, AddonOrderStatus, AddonProduct } from '../../src/schemas/addon.schema';
import { Business } from '../../src/schemas/business.schema';
import { EmailLog } from '../../src/schemas/email.schema';
import { Notification } from '../../src/schemas/notification.schema';
import { Offer } from '../../src/schemas/offer.schema';
import { Payment } from '../../src/schemas/payment.schema';
import { User } from '../../src/schemas/user.schema';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
const video = (fill: number) => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypmp42', 'latin1'), Buffer.alloc(3000, fill)]);

/**
 * Social posts and promo videos: off sale until an admin sets a delivery time and Stripe takes real payments, though a
 * test takeaway can order before that; the owner sends photos, gets a file, asks for changes once, approves and downloads it.
 */
describe('posts and videos', () => {
  let app: NestExpressApplication;
  let http: Server;
  let businesses: Model<Business>;
  let offers: Model<Offer>;
  let orders: Model<AddonOrder>;
  let files: Model<AddonFile>;
  let products: Model<AddonProduct>;
  let payments: Model<Payment>;
  let notes: Model<Notification>;
  let emails: Model<EmailLog>;
  let service: AddonsService;
  let uploads: AddonFilesService;
  let stripe: StripeService;
  let stripeMode: jest.SpyInstance;
  let root: string;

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
  const call = (method: 'get' | 'post' | 'patch', url: string, who: Who, body?: object) => {
    const req = request(http)[method](`/api${url}`).set('Authorization', `Bearer ${tokens[who]}`).set('X-Forwarded-For', `10.3.${Math.floor(++ip / 250)}.${ip % 250}`);
    return body ? req.send(body) : req;
  };

  let count = 0;
  const takeaway = (extra: Partial<Business> = {}, owner: Who = 'owner') => {
    const name = `Video Curry ${++count}`;
    const postcode = `LS6 ${count % 10}AA`;
    return businesses.create({
      name,
      slug: name.toLowerCase().replace(/\s/g, '-'),
      postcode,
      town: 'Leeds',
      status: BusinessStatus.ACTIVE,
      verificationLevel: VerificationLevel.VERIFIED,
      ownerId: people[owner]._id,
      members: [
        { userId: people[owner]._id, role: BusinessMemberRole.OWNER, addedAt: new Date() },
        { userId: people.helper._id, role: BusinessMemberRole.STAFF, addedAt: new Date() },
      ],
      location: { type: 'Point', coordinates: [-1.5734, 53.8188] },
      ...deriveBusinessIdentity({ name, postcode, phone: '0113 496 0001' }),
      ...extra,
    } as Business);
  };
  const deal = (shop: { _id: Types.ObjectId }, extra: Partial<Offer> = {}) =>
    offers.create({ businessId: shop._id, title: 'Two curries for one', discountType: DiscountType.PERCENT, value: 50, displayLabel: '2 for 1', redemptionType: RedemptionType.PHONE, status: OfferStatus.ACTIVE, publishedAt: new Date(), contentFingerprint: `deal-${++count}`, ...extra });

  const product = (key: AddonKey, values: object, who: Who = 'admin') => call('patch', `/admin/addons/products/${key}`, who, values);
  const photo = async (shop: { _id: Types.ObjectId }, kind = 'photo', who: Who = 'owner') =>
    (await call('post', `/businesses/${shop._id}/addons/files`, who).field('kind', kind).attach('file', PNG, 'curry.png').expect(201)).body._id as string;
  const order = (shop: { _id: Types.ObjectId }, body: object, who: Who = 'owner') => call('post', `/businesses/${shop._id}/addons/orders`, who, { productKey: AddonKey.PROMO_VIDEO, rights: true, ...body });
  const deliver = (id: string, file: Buffer, name = 'final.mp4', note?: string, who: Who = 'staff') => {
    const req = call('post', `/admin/addons/orders/${id}/file`, who);
    if (note) void req.field('note', note);
    return req.attach('file', file, name);
  };
  const detail = async (id: string) => (await call('get', `/addon-orders/${id}`, 'owner').expect(200)).body;
  const onServer = async (id: unknown) => existsSync(path.join(root, (await files.findById(id).orFail()).storageKey));
  // Files open without signing in, as a <video> does
  const open = (url: string) => request(http).get(url).buffer(true).parse((res, done) => {
    const chunks: Buffer[] = [];
    res.on('data', (c: Buffer) => chunks.push(c)).on('end', () => done(null, Buffer.concat(chunks)));
  });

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
    files = model(AddonFile.name);
    products = model(AddonProduct.name);
    payments = model(Payment.name);
    notes = model(Notification.name);
    emails = model(EmailLog.name);
    service = app.get(AddonsService, { strict: false });
    uploads = app.get(AddonFilesService, { strict: false });
    stripe = app.get(StripeService, { strict: false });
    root = app.get(StorageService, { strict: false }).root;
    const jwt = app.get(JwtService, { strict: false });
    for (const [key, person] of Object.entries(people)) {
      const user = { ...person, name: key, email: `${key}@content.test` };
      await model<User>(User.name).create({ ...user, emailVerifiedAt: new Date(), passwordHash: 'x' });
      tokens[key as Who] = jwt.sign({ sub: String(user._id), email: user.email, role: user.role, name: user.name });
    }
    stripeMode = jest.spyOn(stripe, 'mode');
  });

  beforeEach(() => stripeMode.mockResolvedValue('live'));

  afterAll(async () => {
    await app?.close();
    jest.restoreAllMocks();
  });

  describe('going on sale', () => {
    it('is off until an admin sets a delivery time and Stripe takes real payments', async () => {
      const shop = await takeaway();
      const listed = async () => (await call('get', `/businesses/${shop._id}/addons/content`, 'owner').expect(200)).body.products.map((p: { key: string }) => p.key);
      const { body } = await call('get', '/admin/addons/products', 'admin').expect(200);
      expect(body.stripe).toBe('live');
      expect(body.products.filter((p: { key: string }) => [AddonKey.SOCIAL_POST, AddonKey.PROMO_VIDEO].includes(p.key as AddonKey))).toMatchObject([
        { name: 'Social post', price: 29, active: false },
        { name: 'Short promo video', price: 79, active: false },
      ]);
      expect(await listed()).toEqual([]);
      await call('post', `/businesses/${shop._id}/addons/files`, 'owner').field('kind', 'photo').attach('file', PNG, 'a.png').expect(400);

      expect((await product(AddonKey.PROMO_VIDEO, { active: true }).expect(400)).body.code).toBe('delivery_needed');
      stripeMode.mockResolvedValue('test');
      expect((await product(AddonKey.PROMO_VIDEO, { active: true, deliveryDays: 5 }).expect(400)).body.code).toBe('stripe_needed');
      stripeMode.mockResolvedValue('live');
      await product(AddonKey.PROMO_VIDEO, { active: true, deliveryDays: 5 }, 'staff').expect(403);
      await product(AddonKey.PROMO_VIDEO, { active: true, deliveryDays: 5, price: 85, cost: 12 }).expect(200);
      const page = (await call('get', `/businesses/${shop._id}/addons/content`, 'owner').expect(200)).body;
      expect(page).toMatchObject({ rights: RIGHTS_WORDING, verified: true, products: [{ key: AddonKey.PROMO_VIDEO, deliveryDays: 5, price: { amount: 85, total: 102 } }] });
      expect(new Date(page.products[0].readyBy).getTime()).toBeGreaterThan(Date.now() + 5 * 24 * 3600_000);
      expect(page.products[0]).not.toHaveProperty('cost');
      await call('get', `/businesses/${shop._id}/addons/content`, 'helper').expect(403);

      // Stripe disconnected: nothing is given away
      stripeMode.mockResolvedValue(null);
      expect(await listed()).toEqual([]);
      await order(shop, {}).expect(400);
      stripeMode.mockResolvedValue('live');
      await product(AddonKey.PROMO_VIDEO, { active: false, price: 79 }).expect(200);
    });

    it('comes off sale once when this version first starts, keeping what an admin wrote', async () => {
      // As they were before
      await products.collection.updateOne({ key: AddonKey.SOCIAL_POST }, { $set: { active: true, name: 'Social media post', description: 'Our own words', price: 35 }, $unset: { testBusinessIds: 1 } });
      await service.onModuleInit();
      expect(await products.findOne({ key: AddonKey.SOCIAL_POST }).lean()).toMatchObject({ active: false, name: 'Social post', description: 'Our own words', price: 35, testBusinessIds: [] });
      await product(AddonKey.SOCIAL_POST, { active: true, deliveryDays: 3, name: 'Social media post' }).expect(200);
      await service.onModuleInit();
      expect(await products.findOne({ key: AddonKey.SOCIAL_POST }).lean()).toMatchObject({ active: true, name: 'Social media post' });
    });
  });

  it('goes from a test order to a file delivered, one change, approval and a download', async () => {
    const shop = await takeaway();
    const offer = await deal(shop);
    // As on the site today: off sale, and Stripe not connected
    stripeMode.mockResolvedValue(null);
    await product(AddonKey.PROMO_VIDEO, { deliveryDays: 5, testBusinessIds: [String(shop._id)] }).expect(200);
    const form = (await call('get', `/businesses/${shop._id}/addons/content`, 'owner').expect(200)).body;
    expect(form).toMatchObject({ products: [{ key: AddonKey.PROMO_VIDEO, test: true, deliveryDays: 5 }], offers: [{ _id: String(offer._id), title: offer.title }] });

    const [logo, one, two] = [await photo(shop, 'logo'), await photo(shop), await photo(shop)];
    const res = await order(shop, { offerId: String(offer._id), logoId: logo, photoIds: [one, two], brief: 'Show the naan' }).expect(201);
    expect(res.body.mode).toBe('test');
    const id = res.body.orderId as string;
    expect(await payments.countDocuments({ businessId: shop._id })).toBe(0);
    expect(await orders.findById(id).lean()).toMatchObject({ test: true, status: AddonOrderStatus.NEW, rightsWording: RIGHTS_WORDING, rightsConfirmedAt: expect.any(Date), dueAt: expect.any(Date) });
    // Someone off the test list can't
    const other = await takeaway();
    await order(other, { offerId: String((await deal(other))._id) }).expect(400);

    // The team sees it in the list it already uses, with the photos
    const queue = (await call('get', '/admin/addons/orders', 'staff').query({ kind: 'work', status: 'new', businessId: String(shop._id) }).expect(200)).body.items;
    expect(queue).toMatchObject([{ _id: id, brief: 'Show the naan', offerId: { title: offer.title }, files: [{ kind: 'logo' }, { kind: 'photo' }, { kind: 'photo' }] }]);
    const picture = await open(queue[0].files[1].url).expect(200).expect('Content-Type', 'image/png');
    expect((picture.body as Buffer).equals(PNG)).toBe(true);

    // It can't be finished without a file, or with the wrong kind
    await call('patch', `/admin/addons/orders/${id}`, 'staff', { status: 'done' }).expect(400);
    await deliver(id, PNG, 'final.png').expect(400);
    await deliver(id, video(1), 'final.mp4', undefined, 'owner').expect(403);
    await deliver(id, video(1), 'final_v3.mp4', 'Here it is').expect(201);
    expect(await notes.findOne({ businessId: shop._id, type: 'addon_ready' }).lean()).toMatchObject({ title: 'Your short promo video is ready to check', link: `/dashboard/addons/orders/${id}` });
    expect((await emails.findOne({ template: 'content_ready', to: 'owner@content.test' }).lean())!.subject).toBe('Your short promo video is ready to check');
    const first = await detail(id);
    expect(first).toMatchObject({ status: 'ready_to_check', file: { mime: 'video/mp4', note: 'Here it is' }, social: { question: SOCIAL_WORDING, allowed: null } });

    // One round of changes
    const overview = async () => (await call('get', '/admin/overview', 'staff').expect(200)).body.queues.addonsWaiting as number;
    const waiting = await overview();
    const changes = (text: string, fileId = first.file._id) => call('post', `/addon-orders/${id}/changes`, 'owner', { fileId, text });
    await changes(' ').expect(400);
    expect((await changes('Make the logo bigger').expect(201)).body).toMatchObject({ status: 'in_progress', ownerSent: 'changes', changeRequest: { text: 'Make the logo bigger' } });
    expect(await overview()).toBe(waiting + 1);
    // Nothing to approve until the new version is there
    await call('post', `/addon-orders/${id}/approve`, 'owner', { fileId: first.file._id, social: false }).expect(409);
    await deliver(id, video(2)).expect(201);
    const second = await detail(id);
    expect(second.file._id).not.toBe(first.file._id);
    expect((await changes('And the music', second.file._id).expect(400)).body.code).toBe('changes_used');

    // They approve what they saw, not an older version, and answer about our social media
    await call('post', `/addon-orders/${id}/approve`, 'owner', { fileId: first.file._id, social: true }).expect(409);
    await call('post', `/addon-orders/${id}/approve`, 'owner', { fileId: second.file._id }).expect(400);
    await call('post', `/addon-orders/${id}/approve`, 'rival', { fileId: second.file._id, social: true }).expect(403);
    const done = (await call('post', `/addon-orders/${id}/approve`, 'owner', { fileId: second.file._id, social: true }).expect(201)).body;
    expect(done).toMatchObject({ status: 'done', social: { allowed: true }, ownerApprovedAt: expect.any(String) });
    expect(done.ownerSent).toBeUndefined();
    // They heard at every stage, by email too
    expect((await emails.find({ template: 'addon_stage', to: 'owner@content.test' }).sort({ createdAt: 1 }).lean()).map((e) => e.subject)).toEqual([
      'Your short promo video: we’ve got your order',
      'Your short promo video: we’re making your changes',
      'Your short promo video: all done',
    ]);
    expect((await orders.findById(id).lean())!.socialUse).toMatchObject({ allowed: true, wording: SOCIAL_WORDING, by: people.owner._id });

    const saved = await open(done.file.downloadUrl).expect(200).expect('Content-Type', 'video/mp4').expect('Content-Disposition', `attachment; filename="${shop.slug}-promo-video-v2.mp4"`);
    expect((saved.body as Buffer).equals(video(2))).toBe(true);
    // Players ask for parts
    const part = await open(done.file.url).set('Range', 'bytes=0-9').expect(206).expect('Content-Range', `bytes 0-9/${video(2).length}`);
    expect(part.body).toHaveLength(10);

    // Finished: no more files, no more changes, but they can take back the permission
    await deliver(id, video(3)).expect(400);
    await changes('One more thing', second.file._id).expect(400);
    expect((await call('post', `/addon-orders/${id}/social`, 'owner', { allowed: false }).expect(201)).body.social.allowed).toBe(false);
    await product(AddonKey.PROMO_VIDEO, { testBusinessIds: [] }).expect(200);
  });

  describe('ordering', () => {
    beforeAll(async () => {
      stripeMode.mockResolvedValue('live');
      await product(AddonKey.PROMO_VIDEO, { active: true, deliveryDays: 5 }).expect(200);
    });

    it('needs an offer of theirs that is on or coming, a photo, and the right to use it', async () => {
      const shop = await takeaway();
      const offerId = String((await deal(shop))._id);
      const photoIds = [await photo(shop)];
      const refused = async (body: object, message: RegExp) => expect((await order(shop, body)).body.message).toMatch(message);
      await refused({ photoIds }, /Choose the offer/);
      await refused({ offerId: String((await deal(shop, { status: OfferStatus.PAUSED }))._id), photoIds }, /isn’t live/);
      await refused({ offerId: String((await deal(shop, { endsAt: new Date(Date.now() - 3600_000) }))._id), photoIds }, /has ended/);
      await refused({ offerId }, /at least one photo/);
      await refused({ offerId, photoIds, rights: false }, /right to use/);
      const rival = await takeaway({}, 'rival');
      await refused({ offerId, photoIds: [await photo(rival, 'photo', 'rival')] }, /no longer there/);
      await call('post', `/businesses/${shop._id}/addons/files`, 'owner').field('kind', 'photo').attach('file', Buffer.from('not a photo at all'), 'a.png').expect(400);
      await call('post', `/businesses/${shop._id}/addons/files`, 'owner').field('kind', 'result').attach('file', PNG, 'a.png').expect(400);
      expect(await orders.countDocuments({ businessId: shop._id })).toBe(0);

      // Waiting for a moderator, straight after they posted it, is fine
      const pending = String((await deal(shop, { status: OfferStatus.PENDING }))._id);
      await order(shop, { offerId: pending, photoIds }).expect(201);
      // A second tap doesn't make a second order
      expect((await order(shop, { offerId: pending, photoIds }).expect(409)).body.code).toBe('files_gone');
      expect(await orders.countDocuments({ businessId: shop._id })).toBe(1);
      expect(await payments.find({ businessId: shop._id }).lean()).toMatchObject([{ kind: 'addon', amount: 79 }]);
    });

    it('pays through Stripe, coming back to the order, and can carry on paying later', async () => {
      const shop = await takeaway();
      const created: Stripe.Checkout.SessionCreateParams[] = [];
      let status = 'open';
      const sessions = {
        create: async (input: Stripe.Checkout.SessionCreateParams) => (created.push(input), { id: 'cs_content', url: 'https://pay.test/cs_content' }),
        retrieve: async () => ({ id: 'cs_content', status, url: status === 'open' ? 'https://pay.test/cs_content' : null }),
      };
      const client = jest.spyOn(stripe, 'client').mockResolvedValue({ checkout: { sessions }, invoices: { retrieve: async () => null } } as unknown as Stripe);
      jest.spyOn(stripe, 'taxRate').mockResolvedValue('txr_1');
      jest.spyOn(stripe, 'customerFor').mockResolvedValue('cus_1');
      const photoIds = [await photo(shop)];
      const { body } = await order(shop, { offerId: String((await deal(shop))._id), photoIds }).expect(201);
      expect(body).toMatchObject({ mode: 'stripe', url: 'https://pay.test/cs_content' });
      expect(created[0]).toMatchObject({ line_items: [{ price_data: { unit_amount: 7900 } }] });
      expect(created[0].success_url).toMatch(new RegExp(`/dashboard/addons/orders/${body.orderId}\\?checkout=success$`));
      expect((await detail(body.orderId)).status).toBe('pending_payment');
      expect((await call('post', `/addon-orders/${body.orderId}/pay`, 'owner').expect(201)).body.url).toBe('https://pay.test/cs_content');
      await call('post', `/addon-orders/${body.orderId}/pay`, 'rival').expect(403);
      status = 'expired';
      await call('post', `/addon-orders/${body.orderId}/pay`, 'owner').expect(400);

      // Photos of an order nobody pays for are deleted after a week; paying keeps them
      expect((await files.findById(photoIds[0]).orFail()).removeAfter!.getTime()).toBeGreaterThan(Date.now() + 6 * 24 * 3600_000);
      await service.paid({ id: 'cs_content', metadata: { orderId: body.orderId }, amount_total: 9480, total_details: { amount_tax: 1580 } } as unknown as Stripe.Checkout.Session);
      expect((await files.findById(photoIds[0]).orFail()).removeAfter).toBeUndefined();
      expect(await detail(body.orderId)).toMatchObject({ status: 'new', dueAt: expect.any(String) });
      expect((await notes.findOne({ businessId: shop._id, type: 'addon_stage' }).lean())!.body).toMatch(/^It should be ready to check by \w+day \d+ \w+\. /);
      client.mockRestore();
    });

    it('deletes photos that were never ordered with', async () => {
      const shop = await takeaway();
      const [unused, used] = [await photo(shop), await photo(shop)];
      await order(shop, { offerId: String((await deal(shop))._id), photoIds: [used] }).expect(201);
      const { storageKey } = await files.findById(unused).orFail();
      await uploads.removeUnused();
      expect(await onServer(unused)).toBe(true);
      await uploads.removeUnused(new Date(Date.now() + 8 * 24 * 3600_000));
      expect(await files.findById(unused)).toBeNull();
      expect(existsSync(path.join(root, storageKey))).toBe(false);
      expect(await onServer(used)).toBe(true);
    });
  });

  it('opens files only with a link we signed, for as long as it lasts', async () => {
    const shop = await takeaway();
    const { url } = (await call('post', `/businesses/${shop._id}/addons/files`, 'owner').field('kind', 'photo').attach('file', PNG, 'a.png').expect(201)).body;
    await open(url).expect(200).expect('Cache-Control', /private/);
    const other = await photo(shop);
    await open(url.replace(/addon-files\/\w+/, `addon-files/${other}`)).expect(403);
    await open(url.replace(/until=\d+/, `until=${Date.now() + 30 * 24 * 3600_000}`)).expect(403);
    await open(url.split('?')[0]).expect(403);
    const later = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 3 * 24 * 3600_000);
    await open(url).expect(403);
    later.mockRestore();
  });

  it('is paid back when it is cancelled, and the file can’t be approved after that', async () => {
    const shop = await takeaway();
    const { body } = await order(shop, { offerId: String((await deal(shop))._id), photoIds: [await photo(shop)] }).expect(201);
    await deliver(body.orderId, video(1)).expect(201);
    const { file } = await detail(body.orderId);
    await call('post', `/admin/addons/orders/${body.orderId}/cancel`, 'admin', { reason: 'They changed their mind' }).expect(201);
    await call('post', `/addon-orders/${body.orderId}/approve`, 'owner', { fileId: file._id, social: false }).expect(409);
    const after = await detail(body.orderId);
    expect(after).toMatchObject({ status: 'cancelled', cancelReason: 'They changed their mind', refundedAt: expect.any(String) });
    expect(after.ownerSent).toBeUndefined();
  });

  it('takes a question to the owner, who can answer with more photos', async () => {
    const shop = await takeaway();
    const { body } = await order(shop, { offerId: String((await deal(shop))._id), photoIds: [await photo(shop)] }).expect(201);
    await call('post', `/addon-orders/${body.orderId}/reply`, 'owner', { text: 'Hello?' }).expect(409);
    await call('post', `/admin/addons/orders/${body.orderId}/ask`, 'owner', { text: 'Got a sharper photo?' }).expect(403);
    await call('post', `/admin/addons/orders/${body.orderId}/ask`, 'staff', { text: 'Got a sharper photo?' }).expect(201);
    expect(await detail(body.orderId)).toMatchObject({ status: 'waiting_for_owner', messages: [{ from: 'team', text: 'Got a sharper photo?' }] });
    expect((await call('post', `/addon-orders/${body.orderId}/reply`, 'owner', { photoIds: [await photo(shop)] }).expect(201)).body).toMatchObject({
      status: 'in_progress',
      ownerSent: 'reply',
      photos: [{ kind: 'photo' }, { kind: 'photo' }],
      messages: [{ from: 'team' }, { from: 'owner', text: 'Sent 1 file' }],
    });
  });

  it('carries on with orders from the first version of these screens', async () => {
    const shop = await takeaway();
    const old = (review: string, extra: object = {}) => orders.collection.insertOne({ businessId: shop._id, productKey: AddonKey.PROMO_VIDEO, kind: 'service', name: 'Short promo video', status: 'in_progress', price: 79, review, ...extra } as never);
    const at = new Date(Date.now() - 3600_000);
    const [waiting, changes] = [await old('waiting'), await old('changes', { changeRequest: { text: 'Bigger logo', at } })];
    await service.onModuleInit();
    const [a, b] = await Promise.all([waiting, changes].map(({ insertedId }) => orders.collection.findOne({ _id: insertedId })));
    expect(a).toMatchObject({ status: 'ready_to_check' });
    expect(b).toMatchObject({ status: 'in_progress', ownerSent: 'changes', ownerSentAt: at });
    for (const order of [a, b]) expect(order).not.toHaveProperty('review');
  });

  it('can be closed by staff for an owner who never answers, once there is a file', async () => {
    const shop = await takeaway();
    const { body } = await order(shop, { offerId: String((await deal(shop))._id), photoIds: [await photo(shop)] }).expect(201);
    await deliver(body.orderId, video(1)).expect(201);
    await call('patch', `/admin/addons/orders/${body.orderId}`, 'staff', { status: 'done' }).expect(200);
    const closed = await detail(body.orderId);
    expect(closed).toMatchObject({ status: 'done', social: { allowed: null } });
    expect(closed.ownerApprovedAt).toBeUndefined();
    expect(closed.file.downloadUrl).toBeTruthy();
  });
});
