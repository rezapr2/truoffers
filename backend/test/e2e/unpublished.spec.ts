import { JwtService } from '@nestjs/jwt';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import { Connection, Model, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { ActorContext } from '../../src/common/actor-context';
import { deriveBusinessIdentity } from '../../src/common/business-identity';
import { BusinessMemberRole, BusinessSource, BusinessStatus, DiscountType, OfferStatus, RedemptionType, Role, VerificationLevel } from '../../src/common/enums';
import { ActorKind, AuthorisationSource, BranchMatchStatus, DomainAuthorisationStatus, OfferManagedBy, OfferOrigin } from '../../src/common/scraper.enums';
import { OfferPublishingService } from '../../src/offers/offer-publishing.service';
import { EmailService } from '../../src/platform/email.service';
import { AdminAuditLog } from '../../src/schemas/admin-audit-log.schema';
import { Business } from '../../src/schemas/business.schema';
import { Notification } from '../../src/schemas/notification.schema';
import { Offer } from '../../src/schemas/offer.schema';
import { ScrapedWebsite } from '../../src/schemas/scraped-website.schema';
import { User } from '../../src/schemas/user.schema';
import { UNPUBLISHED_PITCH } from '../../src/scraper/outreach/invitation-messages';

/** A takeaway is on the site only once it has confirmed: until then its listing is kept, unpublished. */
describe('unpublished listings', () => {
  let app: NestExpressApplication;
  let http: Server;
  let businesses: Model<Business>;
  let offers: Model<Offer>;
  let sites: Model<ScrapedWebsite>;
  let users: Model<User>;
  let audit: Model<AdminAuditLog>;
  let notifications: Model<Notification>;

  const people = {
    admin: { _id: new Types.ObjectId(), name: 'Ada Admin', email: 'admin@example.test', role: Role.SUPER_ADMIN },
    moderator: { _id: new Types.ObjectId(), name: 'Mo Derator', email: 'mod@example.test', role: Role.MODERATOR },
    owner: { _id: new Types.ObjectId(), name: 'Owen Owner', email: 'owen@curry.test', role: Role.CUSTOMER },
    fan: { _id: new Types.ObjectId(), name: 'Fay Fan', email: 'fay@example.test', role: Role.CUSTOMER },
  };
  const tokens = {} as Record<keyof typeof people, string>;

  // Each call comes from its own address, so the per-IP limits don't get in the way of the tests
  let ip = 0;
  const call = (method: 'get' | 'post' | 'patch', path: string, who?: keyof typeof people, body?: object) => {
    const req = request(http)[method](`/api${path}`).set('X-Forwarded-For', `10.2.${Math.floor(++ip / 250)}.${ip % 250}`);
    if (who) req.set('Authorization', `Bearer ${tokens[who]}`);
    return body ? req.send(body) : req;
  };

  let n = 0;
  const listing = (fields: Record<string, unknown> = {}) => {
    n += 1;
    const identity = { name: `Shop ${n}`, postcode: `LS${n} 1AA`, phone: `0113 496 ${String(1000 + n)}` };
    return businesses.create({ ...identity, slug: `shop-${n}`, town: 'Leeds', status: BusinessStatus.UNPUBLISHED, source: BusinessSource.IMPORT, ...deriveBusinessIdentity(identity), ...fields });
  };
  const offerOf = (businessId: Types.ObjectId, title = '20% off everything') =>
    ActorContext.run({ kind: ActorKind.ADMIN, userId: String(people.admin._id), role: Role.SUPER_ADMIN }, () =>
      offers.create({
        businessId,
        title,
        discountType: DiscountType.PERCENT,
        value: 20,
        displayLabel: '20% off',
        redemptionType: RedemptionType.CODE,
        code: 'CURRY20',
        status: OfferStatus.ACTIVE,
        origin: OfferOrigin.SCRAPER,
        managedBy: OfferManagedBy.SCRAPER,
        contentFingerprint: title,
      }),
    );
  const statusOf = async (id: unknown) => (await businesses.findById(id).lean())!.status;
  const lastEntry = (id: Types.ObjectId, action: string) => audit.findOne({ targetId: id, action }).sort({ _id: -1 }).lean();

  /** Where the public site shows the takeaway and its offer. */
  async function shownOn(business: { _id: Types.ObjectId; slug: string }, offer: { _id: Types.ObjectId }) {
    const has = (body: unknown, id: string) => JSON.stringify(body).includes(id);
    const [slug, offerId] = [business.slug, String(offer._id)];
    const read = async (path: string) => (await call('get', path)).body;
    const places = {
      sitemap: has(await read('/businesses/sitemap'), slug) || has(await read('/businesses/sitemap'), offerId),
      directory: has(await read('/businesses?limit=50'), slug),
      page: (await call('get', `/businesses/${slug}`)).status === 200,
      suggestions: has(await read('/search/suggest?q=curry'), slug),
      offers: has(await read('/offers?limit=100'), offerId),
      search: has(await read('/search/offers'), offerId),
      offerPage: (await call('get', `/offers/${offerId}`)).status === 200,
      home: has(await read('/content/home'), offerId),
      code: (await call('post', `/offers/${offerId}/redeem`, undefined, {})).status < 300,
      saved: has((await call('get', '/users/me/saved', 'fan')).body, offerId),
    };
    return Object.entries(places).filter(([, shown]) => shown).map(([place]) => place);
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ logger: ['error'] }));
    const connection = app.get<Connection>(getConnectionToken());
    await connection.dropDatabase();
    await Promise.all(Object.values(connection.models).map((m) => m.syncIndexes()));
    await app.listen(0, '127.0.0.1');
    http = app.getHttpServer();
    businesses = app.get(getModelToken(Business.name));
    offers = app.get(getModelToken(Offer.name));
    sites = app.get(getModelToken(ScrapedWebsite.name));
    users = app.get(getModelToken(User.name));
    audit = app.get(getModelToken(AdminAuditLog.name));
    notifications = app.get(getModelToken(Notification.name));
    const jwt = app.get(JwtService, { strict: false });
    await users.insertMany(Object.values(people).map((p) => ({ ...p, emailVerifiedAt: new Date() })));
    for (const [key, p] of Object.entries(people)) tokens[key as keyof typeof people] = jwt.sign({ sub: String(p._id), email: p.email, role: p.role, name: p.name });
  });
  afterAll(async () => {
    await app?.close();
  });

  describe('a takeaway imported from its website', () => {
    const shop = { name: 'Curry Corner', postcode: 'LS6 4AA', phone: '0113 496 0555', town: 'Leeds' };
    let business: { _id: Types.ObjectId; slug: string };
    let offer: { _id: Types.ObjectId };
    let claimId: string;

    it('starts hidden everywhere, offers included', async () => {
      const site = await sites.create({
        domain: 'curry.test',
        registrableDomain: 'curry.test',
        seedUrl: 'https://curry.test/',
        authorisationStatus: DomainAuthorisationStatus.AUTHORISED,
        authorisationSource: AuthorisationSource.ADMIN_MANUAL,
        businesses: [{ branchPath: '/', matchStatus: BranchMatchStatus.NEW_BUSINESS_PROPOSED }],
      });
      await call('patch', `/admin/scraper/websites/${site._id}/branches?path=%2F`, 'admin', { action: 'create', business: shop }).expect(200);
      business = (await businesses.findOne({ name: shop.name }).lean())!;
      offer = await offerOf(business._id);
      await users.updateOne({ _id: people.fan._id }, { $set: { savedOffers: [String(offer._id)] } });
      expect(await statusOf(business._id)).toBe(BusinessStatus.UNPUBLISHED);
      expect(await shownOn(business, offer)).toEqual([]);
    });

    it('is invited with words that don’t say customers can see it', async () => {
      const { messages } = (await call('post', `/admin/scraper/outreach/${business._id}/invitation`, 'admin').expect(201)).body;
      for (const text of [messages.email.body, messages.whatsapp, messages.phone]) {
        expect(text).toContain(UNPUBLISHED_PITCH);
        expect(text).not.toMatch(/live now|we are showing|and listed/i);
      }
      expect(messages.email.subject).not.toMatch(/listed/);
    });

    it('is found by its owner when they add it, and can be claimed', async () => {
      const again = await call('post', '/onboarding', undefined, { business: shop }).expect(409);
      expect(again.body).toMatchObject({ code: 'possible_duplicates', duplicates: [{ _id: String(business._id), status: BusinessStatus.UNPUBLISHED }] });
      await call('post', '/onboarding', undefined, { businessId: String(business._id) }).expect(201);

      claimId = (await call('post', '/claims', 'owner', { businessId: String(business._id) }).expect(201)).body._id;
      const { devCode } = (await call('post', `/claims/${claimId}/phone/send`, 'owner', { channel: 'sms' }).expect(201)).body;
      await call('post', `/claims/${claimId}/phone/verify`, 'owner', { code: devCode }).expect(201);
      // Answering the phone isn't enough: nobody has checked them yet
      expect(await shownOn(business, offer)).toEqual([]);
    });

    it('goes live, offers included, once the claim is approved', async () => {
      await call('post', `/claims/${claimId}/documents`, 'owner').field('type', 'utility_bill').attach('file', Buffer.from('%PDF-1.4\n% bill\n%%EOF\n'), 'bill.pdf').expect(201);
      await call('post', `/claims/${claimId}/submit`, 'owner').expect(201);
      await call('post', `/admin/claims/${claimId}/approve`, 'moderator', {}).expect(201);
      expect(await statusOf(business._id)).toBe(BusinessStatus.ACTIVE);
      // Every place checked above does show a public one
      expect(await shownOn(business, offer)).toEqual(expect.arrayContaining(['sitemap', 'directory', 'page', 'suggestions', 'offers', 'search', 'offerPage', 'home', 'code', 'saved']));
    });

    it('taken off again, stays off when it is verified again; its owner is told in the dashboard', async () => {
      await call('post', `/admin/businesses/${business._id}/unpublish`, 'admin', {}).expect(201);
      expect(await shownOn(business, offer)).toEqual([]);
      expect(await notifications.countDocuments({ userId: people.owner._id, type: 'business_unpublished' })).toBe(1);
      await call('post', `/admin/businesses/${business._id}/level`, 'admin', { level: VerificationLevel.VERIFIED_PLUS }).expect(201);
      expect(await statusOf(business._id)).toBe(BusinessStatus.UNPUBLISHED);
    });
  });

  it('stays hidden when a claim on it is rejected', async () => {
    const shop = await listing();
    const claimId = (await call('post', '/claims', 'fan', { businessId: String(shop._id) }).expect(201)).body._id;
    const { devCode } = (await call('post', `/claims/${claimId}/phone/send`, 'fan', { channel: 'sms' }).expect(201)).body;
    await call('post', `/claims/${claimId}/phone/verify`, 'fan', { code: devCode }).expect(201);
    await call('post', `/claims/${claimId}/documents`, 'fan').field('type', 'utility_bill').attach('file', Buffer.from('%PDF-1.4\n% bill\n%%EOF\n'), 'bill.pdf').expect(201);
    await call('post', `/claims/${claimId}/submit`, 'fan').expect(201);
    await call('post', `/admin/claims/${claimId}/reject`, 'moderator', { reasonCode: 'mismatch', note: 'Not their shop' }).expect(201);
    expect(await statusOf(shop._id)).toBe(BusinessStatus.UNPUBLISHED);
  });

  it('is published by an admin who records how the takeaway confirmed', async () => {
    const shop = await listing();
    const publish = (who: 'admin' | 'moderator', body: object) => call('post', `/admin/businesses/${shop._id}/publish`, who, body);
    await publish('moderator', { confirmation: 'Phone call' }).expect(403);
    await publish('admin', {}).expect(400);
    await publish('admin', { confirmation: 'Sana, the owner, by phone' }).expect(201);
    expect(await statusOf(shop._id)).toBe(BusinessStatus.ACTIVE);
    expect(await lastEntry(shop._id, 'business.published')).toMatchObject({ note: 'Sana, the owner, by phone' });
    await publish('admin', { confirmation: 'Again' }).expect(400);
  });

  it('takes several off at once, leaving those that aren’t on the site alone', async () => {
    const [a, b, suspended] = [await listing({ status: 'active' }), await listing({ status: 'active' }), await listing({ status: 'suspended' })];
    const ids = [a, b, suspended].map((s) => String(s._id));
    await call('post', '/admin/businesses/unpublish', 'moderator', { ids }).expect(403);
    await call('post', '/admin/businesses/unpublish', 'admin', { ids: [] }).expect(400);
    const done = await call('post', '/admin/businesses/unpublish', 'admin', { ids, note: 'Not confirmed' }).expect(201);
    expect(done.body).toEqual({ unpublished: 2, skipped: 1 });
    expect(await Promise.all(ids.map(statusOf))).toEqual(['unpublished', 'unpublished', 'suspended']);
    expect(await lastEntry(b._id, 'business.unpublished')).toMatchObject({ note: 'Not confirmed' });
    // They can be listed on their own in the admin panel
    const listed = await call('get', '/admin/businesses?status=unpublished', 'admin').expect(200);
    expect(listed.body.items.map((i: { _id: string }) => i._id)).toEqual(expect.arrayContaining(ids.slice(0, 2)));
  });

  it('takes off, and puts back, an old listing that no longer passes validation', async () => {
    const shop = await listing({ status: 'active' });
    await businesses.collection.updateOne({ _id: shop._id }, { $set: { importSource: { domain: 'old.test', importedAt: new Date() } } });
    const next = await listing({ status: 'active' });
    const done = await call('post', '/admin/businesses/unpublish', 'admin', { ids: [String(shop._id), String(next._id)] }).expect(201);
    expect(done.body).toEqual({ unpublished: 2, skipped: 0 });
    await call('post', `/admin/businesses/${shop._id}/publish`, 'admin', { confirmation: 'By phone' }).expect(201);
    expect([await statusOf(shop._id), await statusOf(next._id)]).toEqual(['active', 'unpublished']);
    await call('post', `/admin/businesses/${shop._id}/suspend`, 'admin', { reason: 'Looking into it' }).expect(201);
    await call('post', `/admin/businesses/${shop._id}/unsuspend`, 'admin').expect(201);
    await call('post', `/admin/businesses/${shop._id}/level`, 'admin', { level: VerificationLevel.VERIFIED }).expect(201);
    await call('post', `/admin/businesses/${new Types.ObjectId()}/unpublish`, 'admin', {}).expect(404);
  });

  it('is not published by lifting a suspension', async () => {
    const [hidden, live] = [await listing(), await listing({ status: 'active' })];
    for (const shop of [hidden, live]) {
      await call('post', `/admin/businesses/${shop._id}/suspend`, 'admin', { reason: 'Looking into it' }).expect(201);
      await call('post', `/admin/businesses/${shop._id}/unsuspend`, 'admin').expect(201);
    }
    expect([await statusOf(hidden._id), await statusOf(live._id)]).toEqual(['unpublished', 'active']);
  });

  it('is suspended when the takeaway asks not to be listed, so nobody publishes it', async () => {
    const site = await sites.create({ domain: 'no-thanks.test', registrableDomain: 'no-thanks.test', seedUrl: 'https://no-thanks.test/', authorisationStatus: DomainAuthorisationStatus.AUTHORISED, authorisationSource: AuthorisationSource.ADMIN_MANUAL });
    const shop = await listing({ importSource: { scrapedWebsiteRef: site._id, domain: 'no-thanks.test', importedAt: new Date() } });
    await call('post', '/admin/scraper/opt-outs', 'admin', { domain: 'no-thanks.test', reason: 'They rang and said no' }).expect(201);
    expect(await statusOf(shop._id)).toBe(BusinessStatus.SUSPENDED);
    await call('post', `/admin/businesses/${shop._id}/publish`, 'admin', { confirmation: 'By mistake' }).expect(400);
  });

  it('is on the site after a listing that already was is merged into it', async () => {
    const [live, hidden] = [await listing({ status: 'active' }), await listing()];
    await call('post', `/admin/businesses/${live._id}/merge`, 'admin', { intoId: String(hidden._id) }).expect(201);
    expect(await statusOf(hidden._id)).toBe(BusinessStatus.ACTIVE);
  });

  it('sends its followers nothing about an offer they couldn’t open', async () => {
    const send = jest.spyOn(app.get(EmailService, { strict: false }), 'send').mockResolvedValue(undefined as never);
    const publishing = app.get(OfferPublishingService, { strict: false });
    const members = [{ userId: people.owner._id, role: BusinessMemberRole.OWNER }];
    const [hidden, live] = [await listing({ members }), await listing({ members, status: 'active' })];
    await users.updateOne({ _id: people.fan._id }, { $set: { followedBusinesses: [String(hidden._id), String(live._id)] } });
    await publishing.alertFollowers(await offerOf(hidden._id));
    expect(send).not.toHaveBeenCalled();
    await publishing.alertFollowers(await offerOf(live._id));
    expect(send).toHaveBeenCalledTimes(1);
    send.mockRestore();
  });
});
