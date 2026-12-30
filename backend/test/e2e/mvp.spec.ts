import { JwtService } from '@nestjs/jwt';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import { Connection, Model, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { deriveBusinessIdentity } from '../../src/common/business-identity';
import { ActorContext } from '../../src/common/actor-context';
import { BusinessMemberRole, BusinessStatus, DiscountType, OfferStatus, RedemptionType, Role, SubscriptionStatus, VerificationLevel } from '../../src/common/enums';
import { ActorKind, AuthorisationSource, BranchMatchStatus, DomainAuthorisationStatus, OfferManagedBy, OfferOrigin, OfferVerification } from '../../src/common/scraper.enums';
import { MVP_PLANS } from '../../src/seed/mvp-defaults';
import { AdminAuditLog } from '../../src/schemas/admin-audit-log.schema';
import { Business } from '../../src/schemas/business.schema';
import { Category } from '../../src/schemas/category.schema';
import { Offer } from '../../src/schemas/offer.schema';
import { Plan } from '../../src/schemas/plan.schema';
import { ScrapedWebsite } from '../../src/schemas/scraped-website.schema';
import { SiteSettings } from '../../src/schemas/site-settings.schema';
import { Subscription } from '../../src/schemas/subscription.schema';
import { User } from '../../src/schemas/user.schema';
import { Area } from '../../src/schemas/taxonomy.schema';
import { FhrsService } from '../../src/hygiene/fhrs.service';
import { HygieneService } from '../../src/hygiene/hygiene.service';
import { EmailLog } from '../../src/schemas/email.schema';
import { OfferPublishingService } from '../../src/offers/offer-publishing.service';
import { IMAGE_KINDS, StorageService } from '../../src/platform/storage.service';

/**
 * The MVP spec's main promises, end to end through the HTTP API: roles and permissions, offer publishing
 * (auto-approve and moderation rules), the claim and verification flow, locked profile fields, reports,
 * read-only "view as business", and imported offers looking the same as owner offers in public.
 */
describe('MVP: verification, moderation and permissions', () => {
  let app: NestExpressApplication;
  let http: Server;
  let offers: Model<Offer>;
  let audit: Model<AdminAuditLog>;

  const ids = {
    admin: new Types.ObjectId(),
    moderator: new Types.ObjectId(),
    owner: new Types.ObjectId(),
    staff: new Types.ObjectId(),
    freeOwner: new Types.ObjectId(),
    claimant: new Types.ObjectId(),
    customer: new Types.ObjectId(),
  };
  type Who = keyof typeof ids;
  const tokens = {} as Record<Who, string>;
  const as = (who: Who) => ({ Authorization: `Bearer ${tokens[who]}` });

  // Professional (auto-approve), Free, and an unclaimed listing
  let pro: { _id: Types.ObjectId };
  let free: { _id: Types.ObjectId };
  let unclaimed: { _id: Types.ObjectId; slug: string };
  let importedOfferId: Types.ObjectId;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true, logger: ['error'] }));
    const connection = app.get<Connection>(getConnectionToken());
    await connection.dropDatabase();
    await Promise.all(Object.values(connection.models).map((m) => m.syncIndexes()));
    await app.listen(0, '127.0.0.1');
    http = app.getHttpServer();

    offers = app.get(getModelToken(Offer.name));
    audit = app.get(getModelToken(AdminAuditLog.name));
    await app.get<Model<Plan>>(getModelToken(Plan.name)).insertMany(MVP_PLANS.map((p) => ({ ...p, stripe: {} })));
    await app
      .get<Model<SiteSettings>>(getModelToken(SiteSettings.name))
      .create({ key: 'site', moderation: { bannedWords: ['guaranteed'], maxDiscountPercent: 70, checkLinkDomain: true } });

    const jwt = app.get(JwtService, { strict: false });
    const people: { key: Who; role: Role; email: string; phone?: string }[] = [
      { key: 'admin', role: Role.SUPER_ADMIN, email: 'admin@mvp.test' },
      { key: 'moderator', role: Role.MODERATOR, email: 'moderator@mvp.test' },
      { key: 'owner', role: Role.BUSINESS_OWNER, email: 'owner@pro.test' },
      { key: 'staff', role: Role.BUSINESS_STAFF, email: 'staff@pro.test' },
      { key: 'freeOwner', role: Role.BUSINESS_OWNER, email: 'owner@free.test' },
      { key: 'claimant', role: Role.CUSTOMER, email: 'claimant@mvp.test', phone: '0114 275 0103' },
      { key: 'customer', role: Role.CUSTOMER, email: 'customer@mvp.test' },
    ];
    await app.get<Model<User>>(getModelToken(User.name), { strict: false }).insertMany(
      people.map((p) => ({ _id: ids[p.key], name: p.key, email: p.email, role: p.role, phone: p.phone, emailVerifiedAt: new Date(), passwordHash: 'x' })),
    );
    for (const p of people) tokens[p.key] = jwt.sign({ sub: String(ids[p.key]), email: p.email, role: p.role, name: p.key });

    const businesses = app.get<Model<Business>>(getModelToken(Business.name));
    const listing = (name: string, postcode: string, phone: string, extra: Record<string, unknown> = {}) => ({
      name,
      slug: name.toLowerCase().replace(/\s+/g, '-'),
      postcode,
      phone,
      town: 'Leeds',
      website: `https://${name.toLowerCase().replace(/\s+/g, '')}.test`,
      orderUrl: `https://${name.toLowerCase().replace(/\s+/g, '')}.test/order`,
      ...deriveBusinessIdentity({ name, postcode, phone }),
      ...extra,
    });
    [pro, free, unclaimed] = await businesses.create([
      listing('Pro Pizza', 'LS1 4AP', '0113 496 0123', {
        verificationLevel: VerificationLevel.VERIFIED,
        verifiedAt: new Date(),
        ownerId: ids.owner,
        members: [
          { userId: ids.owner, role: BusinessMemberRole.OWNER, addedAt: new Date() },
          { userId: ids.staff, role: BusinessMemberRole.STAFF, addedAt: new Date() },
        ],
      }),
      listing('Free Fryer', 'LS2 7EY', '0113 496 0456', {
        verificationLevel: VerificationLevel.VERIFIED,
        verifiedAt: new Date(),
        ownerId: ids.freeOwner,
        members: [{ userId: ids.freeOwner, role: BusinessMemberRole.OWNER, addedAt: new Date() }],
      }),
      listing('Golden Wok', 'S1 2HE', '0114 275 0103', { source: 'import' }),
    ]);
    await app.get<Model<Subscription>>(getModelToken(Subscription.name)).create({
      businessId: pro._id,
      userId: ids.owner,
      planKey: 'professional',
      interval: 'monthly',
      price: 39,
      status: SubscriptionStatus.ACTIVE,
      currentPeriodEnd: new Date(Date.now() + 20 * 24 * 3600_000),
    });
    // Only a person may publish an imported offer (offer-lifecycle.guard)
    const imported = await ActorContext.run({ kind: ActorKind.ADMIN, userId: String(ids.admin), role: Role.SUPER_ADMIN }, () =>
      offers.create({
        businessId: unclaimed._id,
        title: '20% off collection orders',
        discountType: DiscountType.PERCENT,
        value: 20,
        displayLabel: '20% off',
        redemptionType: RedemptionType.PHONE,
        status: OfferStatus.ACTIVE,
        origin: OfferOrigin.SCRAPER,
        verification: OfferVerification.ADMIN_VERIFIED,
        managedBy: OfferManagedBy.SCRAPER,
        sourceDomain: 'goldenwok.test',
        contentFingerprint: '20% off collection orders',
      }),
    );
    importedOfferId = imported._id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('enforces the role table on admin routes', async () => {
    await request(http).get('/api/admin/overview').expect(401);
    await request(http).get('/api/admin/overview').set(as('owner')).expect(403);
    await request(http).get('/api/admin/overview').set(as('moderator')).expect(200);
    await request(http).get('/api/admin/claims').set(as('moderator')).expect(200);
    // Prices, money, settings and the admin team stay with super admins
    for (const path of ['/api/admin/plans', '/api/admin/settings', '/api/admin/team', '/api/admin/billing/payments', '/api/admin/coupons']) {
      await request(http).get(path).set(as('moderator')).expect(403);
      await request(http).get(path).set(as('admin')).expect(200);
    }
    // Moderators can suggest a suspension but not suspend
    await request(http).post(`/api/admin/businesses/${free._id}/suspend`).set(as('moderator')).send({ reason: 'Fake offers' }).expect(403);
    await request(http).post(`/api/admin/businesses/${free._id}/suspension-review`).set(as('moderator')).send({ reason: 'Fake offers' }).expect(201);
  });

  it('keeps billing and the team with the owner, not staff', async () => {
    await request(http).get(`/api/businesses/${pro._id}/billing`).set(as('staff')).expect(403);
    await request(http).post(`/api/businesses/${pro._id}/team/invites`).set(as('staff')).send({ email: 'x@mvp.test', role: 'staff' }).expect(403);
    await request(http).get(`/api/businesses/${pro._id}/billing`).set(as('owner')).expect(200);
    await request(http).get(`/api/businesses/${free._id}/manage`).set(as('owner')).expect(403);
  });

  it('auto-approves on a plan that allows it, unless a moderation rule is hit', async () => {
    const clean = await request(http)
      .post(`/api/businesses/${pro._id}/offers`)
      .set(as('staff'))
      .send({ title: 'Free garlic bread over £20', discountType: 'free_item', redemptionType: 'show_in_store', submit: true })
      .expect(201);
    expect(clean.body.decision.status).toBe(OfferStatus.ACTIVE);

    const flagged = await request(http)
      .post(`/api/businesses/${pro._id}/offers`)
      .set(as('owner'))
      .send({ title: 'Guaranteed 80% off everything', discountType: 'percent', value: 80, redemptionType: 'show_in_store', submit: true })
      .expect(201);
    expect(flagged.body.decision.status).toBe(OfferStatus.PENDING);
    expect(flagged.body.decision.flags).toEqual(expect.arrayContaining(['banned_word:guaranteed', 'discount_too_high']));

    const onFree = await request(http)
      .post(`/api/businesses/${free._id}/offers`)
      .set(as('freeOwner'))
      .send({ title: 'Free can of drink', discountType: 'free_item', redemptionType: 'show_in_store', submit: true })
      .expect(201);
    expect(onFree.body.decision.status).toBe(OfferStatus.PENDING);

    // A moderator approves it; the decision is in the audit log with before and after
    const id = onFree.body.offer?._id ?? onFree.body._id;
    await request(http).post(`/api/admin/offers/${id}/approve`).set(as('moderator')).expect(201);
    expect((await offers.findById(id).lean())?.status).toBe(OfferStatus.ACTIVE);
    const entry = await audit.findOne({ action: 'offer.approved', targetId: String(id) }).lean();
    expect(entry?.before).toMatchObject({ status: OfferStatus.PENDING });
    expect(entry?.after).toMatchObject({ status: OfferStatus.ACTIVE });
    expect(String(entry?.actor.userId)).toBe(String(ids.moderator));
  });

  it('holds locked-field edits on a verified listing for a moderator', async () => {
    const res = await request(http).patch(`/api/businesses/${pro._id}`).set(as('owner')).send({ phone: '0113 496 0999', description: 'Wood-fired since 1998' }).expect(200);
    expect(res.body.heldFields).toEqual(['phone']);
    const after = await request(http).get(`/api/businesses/${pro._id}/manage`).set(as('owner')).expect(200);
    expect(after.body.business.phone).toBe('0113 496 0123');
    expect(after.body.business.description).toBe('Wood-fired since 1998');

    const queue = await request(http).get('/api/admin/claims/change-requests').set(as('moderator')).expect(200);
    const change = queue.body.find((c: { businessId: { _id: string } }) => c.businessId._id === String(pro._id));
    await request(http).post(`/api/admin/claims/change-requests/${change._id}/approve`).set(as('moderator')).send({}).expect(201);
    const approved = await request(http).get(`/api/businesses/${pro._id}/manage`).set(as('owner')).expect(200);
    expect(approved.body.business.phone).toBe('0113 496 0999');
  });

  it('lets the takeaway and an admin correct the opening hours, and keeps what they set', async () => {
    const businesses = app.get<Model<Business>>(getModelToken(Business.name));
    const collected = { monday: 'Closed', tuesday: '17:00–23:00' };
    await businesses.updateOne({ _id: pro._id }, { $set: { openingHours: collected, openingHoursSource: 'website', openingHoursCheckedAt: new Date() } });
    const now = async () => (await request(http).get(`/api/businesses/${pro._id}/manage`).set(as('owner')).expect(200)).body.business;
    const patch = (openingHours: unknown) => request(http).patch(`/api/businesses/${pro._id}`).set(as('owner')).send({ openingHours });

    // Saving the profile without touching the hours leaves them collected
    await patch({ tuesday: '17:00–23:00', monday: 'Closed', sunday: '' }).expect(200);
    expect(await now()).toMatchObject({ openingHours: collected, openingHoursSource: 'website' });

    const bad = await patch({ monday: 'evenings' }).expect(400);
    expect(bad.body.message).toContain('Monday');
    await patch({ monday: '5pm-11pm', tuesday: 'closed' }).expect(200);
    expect(await now()).toMatchObject({ openingHours: { monday: '17:00–23:00', tuesday: 'Closed' }, openingHoursSource: 'manual' });

    await request(http).patch(`/api/admin/businesses/${pro._id}`).set(as('admin')).send({ openingHours: { monday: '12:00-14:00, 17:00-23:00' } }).expect(200);
    const corrected = await now();
    expect(corrected.openingHours).toEqual({ monday: '12:00–14:00, 17:00–23:00' });
    expect(corrected.openingHoursSource).toBe('manual');

    const shown = await request(http).get('/api/businesses/pro-pizza').expect(200);
    expect(shown.body.business.openingHours).toEqual(corrected.openingHours);
    expect(shown.body.business).not.toHaveProperty('openingHoursCheckedAt');

    // Cleared: collected again next time
    await patch({}).expect(200);
    const cleared = await now();
    expect(cleared.openingHours).toBeUndefined();
    expect(cleared.openingHoursSource).toBeUndefined();
  });

  it('lets the takeaway and an admin set holiday hours, which the public page gets', async () => {
    const day = (ahead: number) => new Date(Date.now() + ahead * 86_400_000).toISOString().slice(0, 10);
    const send = (who: 'owner' | 'admin', holidayHours: unknown) =>
      request(http).patch(who === 'owner' ? `/api/businesses/${pro._id}` : `/api/admin/businesses/${pro._id}`).set(as(who)).send({ holidayHours });
    const shown = async () => (await request(http).get('/api/businesses/pro-pizza').expect(200)).body.business;

    await send('owner', [{ date: day(9), hours: '12pm-6pm' }, { date: day(2), hours: 'closed' }, { date: day(-9), hours: 'Closed' }]).expect(200);
    expect((await shown()).holidayHours).toEqual([{ date: day(2), hours: 'Closed' }, { date: day(9), hours: '12:00–18:00' }]);

    expect((await send('owner', [{ date: day(2), hours: 'late' }]).expect(400)).body.message).toContain(day(2).split('-').reverse().join('/'));
    await send('owner', [{ date: 'Christmas', hours: 'Closed' }]).expect(400);
    // Saving something else leaves them alone
    await request(http).patch(`/api/businesses/${pro._id}`).set(as('owner')).send({ minOrder: 12 }).expect(200);
    expect((await shown()).holidayHours).toHaveLength(2);

    await send('admin', [{ date: day(2), hours: '17:00-21:00' }]).expect(200);
    expect((await shown()).holidayHours).toEqual([{ date: day(2), hours: '17:00–21:00' }]);
    await send('owner', []).expect(200);
    expect(await shown()).not.toHaveProperty('holidayHours');
  });

  it('lets an admin, not a moderator, tie a listing to a register entry by hand', async () => {
    const fhrs = app.get(FhrsService, { strict: false });
    const entry = { fhrsId: '1748564', name: 'Freyaz', address: '9 Trading Estate, Leeds', postcode: 'LS2 7EY', rating: '1', ratingDate: '2025-09-10T00:00:00', ratingKey: 'fhrs_1_en-gb' };
    const atPostcode = jest.spyOn(fhrs, 'atPostcode').mockResolvedValue([entry]);
    const byId = jest.spyOn(fhrs, 'byId').mockImplementation(async (id) => (id === entry.fhrsId ? entry : null));
    const businesses = app.get<Model<Business>>(getModelToken(Business.name));
    const path = `/api/admin/businesses/${free._id}/hygiene`;
    const shown = async () => (await request(http).get('/api/businesses/free-fryer').expect(200)).body.business;

    for (const call of [request(http).get(`${path}/search`), request(http).post(path).send({ fhrsId: entry.fhrsId }), request(http).delete(path)]) {
      await call.set(as('moderator')).expect(403);
    }
    const results = await request(http).get(`${path}/search`).set(as('admin')).expect(200);
    expect(atPostcode).toHaveBeenLastCalledWith('LS2 7EY');
    expect(results.body).toEqual([entry]);

    await request(http).post(path).set(as('admin')).send({ fhrsId: 'abc' }).expect(400);
    await request(http).post(path).set(as('admin')).send({ fhrsId: '999' }).expect(404);
    await request(http).post(path).set(as('admin')).send({ fhrsId: entry.fhrsId }).expect(201);
    const rated = await shown();
    expect(rated).toMatchObject({ fhrsId: entry.fhrsId, fhrsRating: '1', fhrsScheme: 'fhrs' });
    expect(rated).not.toHaveProperty('fhrsPickedPostcode');

    // Renaming the listing doesn't shake the rating off
    await request(http).patch(`/api/admin/businesses/${free._id}`).set(as('admin')).send({ name: 'Free Fryer Express' }).expect(200);
    await app.get(HygieneService, { strict: false }).check((await businesses.findById(free._id).lean()) as never);
    expect(await shown()).toMatchObject({ name: 'Free Fryer Express', fhrsRating: '1' });
    await request(http).patch(`/api/admin/businesses/${free._id}`).set(as('admin')).send({ name: 'Free Fryer' }).expect(200);

    await request(http).delete(path).set(as('admin')).expect(200);
    expect(await shown()).not.toHaveProperty('fhrsRating');
    const trail = await audit.find({ targetId: free._id, action: /^business\.hygiene/ }).sort({ createdAt: 1 }).lean();
    expect(trail.map((e) => e.action)).toEqual(['business.hygiene_picked', 'business.hygiene_automatic']);
    expect(trail[0].after).toMatchObject({ fhrsId: entry.fhrsId, name: 'Freyaz', rating: '1' });
    atPostcode.mockRestore();
    byId.mockRestore();
  });

  it('lets staff give a listing a logo when adding or editing it, and take it away', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const uploaded = await request(http).post('/api/uploads/image').set(as('moderator')).attach('file', png, { filename: 'logo.png', contentType: 'image/png' }).expect(201);
    const logoUrl: string = uploaded.body.url;
    expect(logoUrl).toMatch(/^\/api\/files\/public\/.+\.png$/);

    const created = await request(http).post('/api/admin/businesses').set(as('admin')).send({ name: 'Logo Kebab', postcode: 'LS6 1AA', logoUrl }).expect(201);
    expect(created.body.logoUrl).toBe(logoUrl);
    await request(http).post('/api/admin/businesses').set(as('admin')).send({ name: 'Bad Logo Kebab', postcode: 'LS6 1AB', logoUrl: 'javascript:alert(1)' }).expect(400);

    const shown = async () => (await request(http).get(`/api/businesses/${created.body.slug}`).expect(200)).body.business;
    const path = `/api/admin/businesses/${created.body._id}`;
    await request(http).patch(path).set(as('moderator')).send({ logoUrl: '' }).expect(200);
    expect(await shown()).not.toHaveProperty('logoUrl');
    await request(http).patch(path).set(as('moderator')).send({ logoUrl }).expect(200);
    expect((await shown()).logoUrl).toBe(logoUrl);
    await request(http).patch(path).set(as('moderator')).send({ logoUrl: 'http://example.test/logo.png' }).expect(400);
    await request(http).patch(path).set(as('customer')).send({ logoUrl: '' }).expect(403);
    expect((await shown()).logoUrl).toBe(logoUrl);

    // A logo the robot took from the website: taken off by a person, it isn't taken again, and our copy goes
    const businesses = app.get<Model<Business>>(getModelToken(Business.name));
    const copy = await app.get(StorageService).save('public', png, IMAGE_KINDS, 1024 * 1024);
    const source = 'https://logokebab.test/wp-content/uploads/logo.png';
    await businesses.updateOne({ _id: created.body._id }, { $set: { logoUrl: copy.url, logoSource: 'website', logoSourceUrl: source } });
    const fromWebsite = await shown();
    expect(fromWebsite).toMatchObject({ logoUrl: copy.url, logoSource: 'website' });
    expect(fromWebsite).not.toHaveProperty('logoSourceUrl');
    await request(http).patch(path).set(as('moderator')).send({ logoUrl: '' }).expect(200);
    const removed = await businesses.findById(created.body._id).lean();
    expect(removed).toMatchObject({ logoRejectedUrl: source });
    for (const field of ['logoUrl', 'logoSource', 'logoSourceUrl']) expect(removed).not.toHaveProperty(field);
    expect(await shown()).not.toHaveProperty('logoRejectedUrl');
    await request(http).get(copy.url!).expect(404);
  });

  it('runs a claim from phone check to verified, releasing offers saved while unverified', async () => {
    const started = await request(http).post('/api/claims').set(as('claimant')).send({ businessId: String(unclaimed._id) }).expect(201);
    const claimId = started.body._id;

    const sent = await request(http).post(`/api/claims/${claimId}/phone/send`).set(as('claimant')).send({ channel: 'sms' }).expect(201);
    expect(sent.body.devCode).toMatch(/^\d{6}$/);
    await request(http).post(`/api/claims/${claimId}/phone/verify`).set(as('claimant')).send({ code: sent.body.devCode === '000000' ? '111111' : '000000' }).expect(400);
    await request(http).post(`/api/claims/${claimId}/phone/verify`).set(as('claimant')).send({ code: sent.body.devCode }).expect(201);

    // Level 1: the claimant can draft, but nothing goes live
    const listing = await request(http).get(`/api/businesses/${unclaimed.slug}`).expect(200);
    expect(listing.body.business.verificationLevel).toBe(VerificationLevel.CLAIM_PENDING);
    const draft = await request(http)
      .post(`/api/businesses/${unclaimed._id}/offers`)
      .set(as('claimant'))
      .send({ title: 'Free prawn crackers', discountType: 'free_item', redemptionType: 'show_in_store', submit: true })
      .expect(201);
    expect(draft.body.decision.status).toBe(OfferStatus.DRAFT);

    // Phone alone is not enough: one more piece of evidence
    await request(http).post(`/api/claims/${claimId}/submit`).set(as('claimant')).expect(400);
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
    await request(http).post(`/api/claims/${claimId}/documents`).set(as('claimant')).field('type', 'business_rates').attach('file', pdf, { filename: 'rates.pdf', contentType: 'application/pdf' }).expect(201);
    await request(http).post(`/api/claims/${claimId}/submit`).set(as('claimant')).expect(201);

    // The moderator sees it side by side; documents are private
    const detail = await request(http).get(`/api/admin/claims/${claimId}`).set(as('moderator')).expect(200);
    expect(detail.body.signals.listingPhoneMatchesCheck).toBe(true);
    const docId = detail.body.documents[0]._id;
    await request(http).get(`/api/admin/claims/${claimId}/documents/${docId}`).expect(401);
    await request(http).get(`/api/admin/claims/${claimId}/documents/${docId}`).set(as('customer')).expect(403);
    await request(http).get(`/api/admin/claims/${claimId}/documents/${docId}`).set(as('moderator')).expect(200);

    await request(http).post(`/api/admin/claims/${claimId}/approve`).set(as('moderator')).send({ note: 'Rates bill matches' }).expect(201);
    const verified = await request(http).get(`/api/businesses/${unclaimed.slug}`).expect(200);
    expect(verified.body.business.verificationLevel).toBe(VerificationLevel.VERIFIED);
    expect(verified.body.business.claimState).toBe('verified');
    // On Free the held draft goes to the moderator queue
    expect((await offers.findOne({ title: 'Free prawn crackers' }).lean())?.status).toBe(OfferStatus.PENDING);
    expect(await audit.exists({ action: 'claim.approved', targetId: String(claimId) })).toBeTruthy();
  });

  it('shows imported offers exactly like owner offers in public', async () => {
    const res = await request(http).get(`/api/offers/${importedOfferId}`).expect(200);
    for (const field of ['imported', 'sourceDomain', 'origin', 'verification', 'managedBy', 'sources']) expect(res.body).not.toHaveProperty(field);
  });

  it('hides an offer after reports from three different people, and restores it when the reports are rejected', async () => {
    const offer = await offers.findOne({ title: 'Free garlic bread over £20' }).lean();
    for (const deviceId of ['device-a', 'device-b', 'device-c']) {
      await request(http).post(`/api/offers/${offer!._id}/reports`).field('reason', 'not_honoured').field('deviceId', deviceId).expect(201);
    }
    await request(http).post(`/api/offers/${offer!._id}/reports`).field('reason', 'not_honoured').field('deviceId', 'device-a').expect(409);
    await request(http).get(`/api/offers/${offer!._id}`).expect(404);

    const queue = await request(http).get('/api/admin/reports').set(as('moderator')).expect(200);
    const reportCase = queue.body.items.find((c: { offerId: { _id: string } }) => c.offerId._id === String(offer!._id));
    expect(reportCase).toMatchObject({ autoHidden: true, reportCount: 3 });
    await request(http).post(`/api/admin/reports/${reportCase._id}/reject`).set(as('moderator')).send({ note: 'Checked with the shop: offer is honoured.' }).expect(201);
    await request(http).get(`/api/offers/${offer!._id}`).expect(200);
  });

  it('lets an admin view as the business, read-only and logged', async () => {
    await request(http).post(`/api/admin/businesses/${pro._id}/impersonate`).set(as('moderator')).expect(403);
    const session = await request(http).post(`/api/admin/businesses/${pro._id}/impersonate`).set(as('admin')).expect(201);
    const viewAs = { Authorization: `Bearer ${session.body.accessToken}` };
    await request(http).get(`/api/businesses/${pro._id}/manage`).set(viewAs).expect(200);
    await request(http).patch(`/api/businesses/${pro._id}`).set(viewAs).send({ description: 'changed while viewing' }).expect(403);
    expect(await audit.exists({ action: 'business.impersonated', targetId: String(pro._id) })).toBeTruthy();
  });

  it('exports admin lists as CSV', async () => {
    for (const path of ['/api/admin/businesses?format=csv', '/api/admin/offers?status=all&format=csv', '/api/admin/claims?status=all&format=csv', '/api/admin/reports?status=all&format=csv', '/api/admin/audit?format=csv']) {
      const res = await request(http).get(path).set(as('admin')).expect(200);
      expect(res.headers['content-type']).toContain('text/csv');
    }
  });

  it("builds a customer's Following feed from the takeaways they follow", async () => {
    await request(http).get('/api/users/me/following').expect(401);
    const empty = await request(http).get('/api/users/me/following').set(as('customer')).expect(200);
    expect(empty.body).toEqual({ offers: [], businesses: [] });

    await request(http).post('/api/users/me/follow').set(as('customer')).send({ businessId: String(unclaimed._id) }).expect(201);
    await request(http).post('/api/users/me/follow').set(as('customer')).send({ businessId: String(free._id) }).expect(201);
    const feed = await request(http).get('/api/users/me/following').set(as('customer')).expect(200);
    expect(feed.body.businesses.map((b: { _id: string }) => b._id).sort()).toEqual([String(unclaimed._id), String(free._id)].sort());
    // Live offers from followed takeaways only, with the takeaway attached for the card
    const offerIds = feed.body.offers.map((o: { _id: string }) => o._id);
    expect(offerIds).toContain(String(importedOfferId));
    expect(feed.body.offers.every((o: { businessId: { _id: string } }) => [String(unclaimed._id), String(free._id)].includes(o.businessId._id))).toBe(true);
    expect(feed.body.offers.every((o: { status: string }) => ['active', 'revision_pending'].includes(o.status))).toBe(true);

    // The empty feed's suggestions: the most followed takeaways come first
    const popular = await request(http).get('/api/businesses?sort=popular&limit=2').expect(200);
    expect(popular.body.items.map((b: { _id: string }) => b._id).sort()).toEqual([String(unclaimed._id), String(free._id)].sort());
  });

  it('names the place for the header location pill, with or without postcodes.io', async () => {
    // Offline the town comes from the city covering the district
    await app.get<Model<Area>>(getModelToken(Area.name)).create({ name: 'Leeds', slug: 'leeds', postcodeDistricts: ['LS6'] });
    const ls6 = await request(http).get('/api/search/locate?postcode=LS6').expect(200);
    expect(ls6.body.area).toBe('LS6');
    expect(ls6.body.label).toMatch(/LS6$/);
    expect(ls6.body.town).toBeTruthy();
    await request(http).get('/api/search/locate?postcode=not-a-postcode').expect(400);
    await request(http).get('/api/search/locate').expect(400);
  });

  it('suggests postcodes, towns and takeaways as people type', async () => {
    const short = await request(http).get('/api/search/suggest?q=L').expect(200);
    expect(short.body).toEqual({ postcodes: [], towns: [], takeaways: [] });

    // A town (the Leeds city from the test above) and the takeaways whose names match
    const town = await request(http).get('/api/search/suggest?q=lee').expect(200);
    expect(town.body.towns).toContainEqual({ name: 'Leeds', area: 'LS6' });
    const pizza = await request(http).get('/api/search/suggest?q=pizza').expect(200);
    expect(pizza.body.takeaways.map((t: { name: string }) => t.name)).toContain('Pro Pizza');
    expect(pizza.body.postcodes).toEqual([]);

    // Postcodes: the whole district first, then full postcodes (from postcodes.io when it is reachable)
    const ls6 = await request(http).get('/api/search/suggest?q=LS6').expect(200);
    expect(ls6.body.postcodes[0]).toBe('LS6');
    // Regex characters are searched for literally
    await request(http).get(`/api/search/suggest?q=${encodeURIComponent('(.*')}`).expect(200);
  });

  it('lists an offer an admin marks Featured first in search, after paid placements', async () => {
    const ids = async (query = '') =>
      (await request(http).get(`/api/search/offers${query}`).expect(200)).body.offers.map((o: { _id: string }) => o._id) as string[];
    const before = await ids();
    expect(before.length).toBeGreaterThan(1);
    const last = before[before.length - 1];

    await request(http).post(`/api/admin/offers/${last}/feature`).set(as('admin')).send({ featured: true }).expect(201);
    expect((await ids())[0]).toBe(last);
    // A sort the visitor picks still decides the order
    const newest = await ids('?sort=newest');
    const created = await offers.find({ _id: { $in: newest } }).select('createdAt').lean();
    const at = new Map(created.map((o) => [String(o._id), (o as { createdAt?: Date }).createdAt?.getTime() ?? 0]));
    expect(newest.map((id) => at.get(id))).toEqual([...newest.map((id) => at.get(id)!)].sort((a, b) => b - a));

    await request(http).post(`/api/admin/offers/${last}/feature`).set(as('admin')).send({ featured: false }).expect(201);
    expect(await ids()).toEqual(before);
  });

  it("keeps an offer's 'Available for' consistent with its deal type", async () => {
    const post = (body: object) => request(http).post(`/api/businesses/${pro._id}/offers`).set(as('owner')).send({ redemptionType: 'show_in_store', ...body });
    const none = await post({ title: 'Nothing anywhere', discountType: 'free_item', delivery: false, collection: false }).expect(400);
    expect(none.body.message).toMatch(/collection, delivery or both/);
    await post({ title: 'Free delivery tonight', discountType: 'free_delivery', delivery: false, collection: true }).expect(400);
    await post({ title: '10% off collection', discountType: 'collection_discount', value: 10, delivery: true, collection: false }).expect(400);
    const made = await post({ title: '10% off collection', discountType: 'collection_discount', value: 10, delivery: false, collection: true }).expect(201);
    expect(made.body.offer).toMatchObject({ valueUnit: 'percent', orderTypes: ['collection'] });
  });

  it('keeps what an offer’s title is written from, for owners and admins alike', async () => {
    const post = (body: object) => request(http).post(`/api/businesses/${pro._id}/offers`).set(as('owner')).send({ redemptionType: 'show_in_store', submit: true, ...body });
    const deal = { title: '15% off your order', description: 'Every day.\nNot on drinks.', discountType: 'percent', value: 15, minOrder: 20, item: 'All pizzas', maxDiscount: 25, collection: true, delivery: true };
    await post({ ...deal, maxDiscount: 0 }).expect(400);
    await post({ ...deal, item: 'x'.repeat(61) }).expect(400);
    const created = await post(deal).expect(201);
    const id = created.body.offer._id;
    const shown = async () => (await request(http).get(`/api/offers/${id}`).expect(200)).body;
    expect(await shown()).toMatchObject({
      originalText: '15% off your order\nEvery day.\nNot on drinks.',
      valueUnit: 'percent',
      value: 15,
      minOrder: 20,
      maxDiscount: 25,
      item: 'All pizzas',
      orderTypes: ['collection', 'delivery'],
    });
    await request(http).patch(`/api/offers/${id}`).set(as('owner')).send({ ...deal, redemptionType: 'show_in_store', item: '', maxDiscount: null, delivery: false }).expect(200);
    const changed = await shown();
    expect(changed).toMatchObject({ orderTypes: ['collection'], originalText: '15% off your order\nEvery day.\nNot on drinks.' });
    expect(changed).not.toHaveProperty('item');
    expect(changed).not.toHaveProperty('maxDiscount');
  });

  it('sends a free offer that doesn’t say what is free to a moderator, who names it', async () => {
    const deal = { title: 'Free offer over £40', discountType: 'free_item', redemptionType: 'show_in_store' };
    const held = await request(http).post(`/api/businesses/${pro._id}/offers`).set(as('owner')).send({ ...deal, minOrder: 40, submit: true }).expect(201);
    expect(held.body.decision).toMatchObject({ status: OfferStatus.PENDING, flags: ['free_item_unnamed'] });
    const id = held.body.offer._id;

    // One already live is in the same queue, until a moderator has dealt with it
    const live = await offers.create({ businessId: pro._id, ...deal, title: 'Free offer over £25', displayLabel: 'Freebie', value: 0, status: OfferStatus.ACTIVE, moderationFlags: ['free_item_unnamed'] });
    const queue = async () => (await request(http).get('/api/admin/offers?status=queue').set(as('moderator')).expect(200)).body;
    const waiting = await queue();
    const queued = waiting.items.map((o: { _id: string }) => o._id);
    expect(queued).toEqual(expect.arrayContaining([String(id), String(live._id)]));
    expect(waiting.statusCounts.queue).toBe(waiting.total);

    await request(http).patch(`/api/admin/offers/${id}`).set(as('moderator')).send({ ...deal, item: 'Garlic bread', approve: true }).expect(200);
    expect(await offers.findById(id).lean()).toMatchObject({ status: OfferStatus.ACTIVE, item: 'Garlic bread' });
    await request(http).patch(`/api/admin/offers/${live._id}`).set(as('moderator')).send({ ...deal, title: 'Free offer over £25', item: 'Naan' }).expect(200);
    expect(await offers.findById(live._id).lean()).toMatchObject({ status: OfferStatus.ACTIVE, item: 'Naan' });
    const left = (await queue()).items.map((o: { _id: string }) => o._id);
    expect(left).not.toContain(String(id));
    expect(left).not.toContain(String(live._id));
  });

  it('takes a card label of up to 40 characters and an optional price, which the owner or an admin can change or take off', async () => {
    const label = '2 large pizzas, chips & 2 drinks for £25';
    expect(label).toHaveLength(40);
    const deal = { title: 'Family pizza night', discountType: 'meal_deal', redemptionType: 'show_in_store' };
    const post = (body: object) => request(http).post(`/api/businesses/${pro._id}/offers`).set(as('owner')).send({ ...deal, ...body });
    await post({ displayLabel: `${label}!` }).expect(400);
    expect((await post({ promotionalPrice: 0 }).expect(400)).body.message).toContain('The price has to be more than £0');
    expect((await post({ promotionalPrice: 1500 }).expect(400)).body.message).toContain('The price can be £1,000 at most');
    expect((await post({ promotionalPrice: 12.999 }).expect(400)).body.message).toContain('Enter the price in pounds and pence, e.g. 12.99');
    const created = await post({ displayLabel: label, value: 25, promotionalPrice: 25, submit: true }).expect(201);
    const id = created.body.offer._id;
    expect(created.body.offer).toMatchObject({ displayLabel: label, promotionalPrice: 25, status: OfferStatus.ACTIVE });
    expect((await request(http).get(`/api/offers/${id}`).expect(200)).body).toMatchObject({ displayLabel: label, promotionalPrice: 25 });

    // An admin changes the price, then takes it off; the audit log keeps both
    const edit = (body: object) => request(http).patch(`/api/admin/offers/${id}`).set(as('moderator')).send({ ...deal, displayLabel: label, ...body });
    await edit({ promotionalPrice: 22.5, value: 22.5 }).expect(200);
    expect(await offers.findById(id).lean()).toMatchObject({ promotionalPrice: 22.5, value: 22.5 });
    await edit({ promotionalPrice: null, value: 0 }).expect(200);
    expect(await offers.findById(id).lean()).not.toHaveProperty('promotionalPrice');
    const logged = await audit.find({ action: 'offer.edited_by_admin', targetId: String(id) }).sort({ createdAt: 1 }).lean();
    expect(logged.map((e) => [e.before?.promotionalPrice, e.after?.promotionalPrice])).toEqual([
      [25, 22.5],
      [22.5, undefined],
    ]);

    // So can the owner
    const update = (body: object) => request(http).patch(`/api/offers/${id}`).set(as('owner')).send({ ...deal, ...body });
    await update({ promotionalPrice: 19.99, value: 19.99 }).expect(200);
    expect((await offers.findById(id).lean())?.promotionalPrice).toBe(19.99);
    await update({ promotionalPrice: null, value: 0 }).expect(200);
    expect(await offers.findById(id).lean()).not.toHaveProperty('promotionalPrice');
  });

  it('suggests other offers nearby for an offer page, and copes with unknown offers', async () => {
    const nearby = await request(http).get(`/api/offers/${importedOfferId}/nearby`).expect(200);
    expect(Array.isArray(nearby.body)).toBe(true);
    expect(nearby.body.every((o: { businessId: { _id: string } }) => o.businessId._id !== String(unclaimed._id))).toBe(true);
    expect((await request(http).get('/api/offers/not-an-id/nearby').expect(200)).body).toEqual([]);
  });

  it('texts followers who confirmed a mobile, alongside the email', async () => {
    await request(http).patch('/api/users/me').set(as('customer')).send({ offerAlertsSms: true }).expect(400);
    const start = await request(http).post('/api/users/me/alert-phone').set(as('customer')).send({ phone: '07400 123456' }).expect(201);
    expect(start.body.phoneHint).toBe('•••• 456');
    await request(http).post('/api/users/me/alert-phone/verify').set(as('customer')).send({ code: start.body.devCode === '000000' ? '111111' : '000000' }).expect(400);
    const on = await request(http).post('/api/users/me/alert-phone/verify').set(as('customer')).send({ code: start.body.devCode }).expect(201);
    expect(on.body).toEqual({ offerAlerts: true, offerAlertsSms: true, offerAlertPhoneHint: '•••• 456' });

    // The customer follows the unclaimed listing (see the Following feed test)
    await app.get(OfferPublishingService).alertFollowers({ _id: importedOfferId, title: '20% off collection orders', businessId: unclaimed._id });
    const log = app.get<Model<EmailLog>>(getModelToken(EmailLog.name));
    const texts = await log.find({ to: '+447400123456', template: 'follower_offer_alert', subject: 'SMS' }).lean();
    expect(texts).toHaveLength(1);
    expect(await log.countDocuments({ to: 'customer@mvp.test', template: 'follower_offer_alert' })).toBeGreaterThanOrEqual(1);

    // The link at the end of the text stops these texts, and nothing else
    const token = / Unsubscribe: \S+\/u\/([0-9A-Za-z]+)$/.exec(texts[0].body)![1];
    const off = await request(http).post('/api/users/unsubscribe').send({ t: token }).expect(200);
    expect(off.body).toEqual({ unsubscribed: true, channel: 'alerts_sms' });
    const me = await request(http).patch('/api/users/me').set(as('customer')).send({}).expect(200);
    expect(me.body).toMatchObject({ offerAlerts: true, offerAlertsSms: false, offerAlertPhoneHint: '•••• 456' });
  });

  it('shows delivery radius, areas and minimum order on the public profile', async () => {
    // The profile form sends every field, including an empty email
    await request(http).patch(`/api/businesses/${pro._id}`).set(as('owner')).send({ email: '', deliveryRadiusMiles: 3, deliveryAreas: ['LS1', 'LS6'], minOrder: 12 }).expect(200);
    await request(http).patch(`/api/businesses/${pro._id}`).set(as('owner')).send({ email: 'not-an-email' }).expect(400);
    const listing = await app.get<Model<Business>>(getModelToken(Business.name)).findById(pro._id).lean();
    const profile = await request(http).get(`/api/businesses/${listing!.slug}`).expect(200);
    expect(profile.body.business).toMatchObject({ deliveryRadiusMiles: 3, deliveryAreas: ['LS1', 'LS6'], minOrder: 12 });

    // Clearing them, and removing a logo, leaves nothing behind
    await request(http).patch(`/api/businesses/${pro._id}`).set(as('owner')).send({ logoUrl: '/api/files/public/logo.png' }).expect(200);
    await request(http).patch(`/api/businesses/${pro._id}`).set(as('owner')).send({ logoUrl: '', deliveryRadiusMiles: 0, deliveryAreas: [], minOrder: 0 }).expect(200);
    const cleared = (await request(http).get(`/api/businesses/${listing!.slug}`).expect(200)).body.business;
    expect(cleared.logoUrl).toBeUndefined();
    expect(cleared.deliveryRadiusMiles).toBeUndefined();
    expect(cleared.deliveryAreas).toBeUndefined();
    expect(cleared.minOrder).toBeUndefined();
  });

  it('shows only active owner testimonials on the For business page, edited by content admins', async () => {
    const testimonials = [
      { quote: 'Orders come straight to our own site now.', author: 'Sam', business: 'Sam’s Kitchen', town: 'Leeds', active: true },
      { quote: 'Not ready yet.', author: 'Ali', business: 'Ali’s Grill', active: false },
      { quote: '', author: 'Nobody', business: 'Blank', active: true },
    ];
    await request(http).put('/api/admin/content/testimonials').set(as('owner')).send({ testimonials }).expect(403);
    const saved = await request(http).put('/api/admin/content/testimonials').set(as('admin')).send({ testimonials }).expect(200);
    // Entries without a quote, name or takeaway are dropped
    expect(saved.body.map((t: { author: string }) => t.author)).toEqual(['Sam', 'Ali']);
    const shown = await request(http).get('/api/content/testimonials').expect(200);
    expect(shown.body).toEqual([expect.objectContaining({ author: 'Sam', business: 'Sam’s Kitchen', town: 'Leeds' })]);
  });

  it('refuses a street as the town, when a takeaway is added and when it is edited', async () => {
    const shop = { name: 'Town Check Grill', postcode: 'LS6 1AA' };
    const refused = await request(http).post('/api/admin/businesses').set(as('admin')).send({ ...shop, town: 'Dartmouth Middleway' }).expect(400);
    expect(refused.body.code).toBe('unknown_town');
    const model = app.get<Model<Business>>(getModelToken(Business.name));
    expect(await model.countDocuments({ name: shop.name })).toBe(0);

    const { body } = await request(http).post('/api/admin/businesses').set(as('admin')).send({ ...shop, town: ' Leeds ' }).expect(201);
    expect(body.town).toBe('Leeds');
    const edit = (fields: object) => request(http).patch(`/api/admin/businesses/${body._id}`).set(as('admin')).send(fields);
    await edit({ town: 'Otley Road' }).expect(400);
    // Saved before towns were checked: the rest of the form still saves
    await model.updateOne({ _id: body._id }, { $set: { town: 'Otley Road' } });
    await edit({ town: 'Otley Road', description: 'Grilled to order' }).expect(200);
    await model.deleteOne({ _id: body._id });
  });

  it('filters and sorts the takeaway directory, and counts live offers per cuisine', async () => {
    const [kebab, sushi] = await app.get<Model<Category>>(getModelToken(Category.name)).create([
      { name: 'Kebab test', slug: 'kebab-test', businessCount: 3 },
      { name: 'Sushi test', slug: 'sushi-test', businessCount: 0 },
    ]);
    // Raw inserts: map positions and ratings as the directory sees them. LS6, LS8 (Leeds) and S1 (Sheffield, ~30 mi away)
    const place = (name: string, coordinates: [number, number], extra: Record<string, unknown>) => ({
      _id: new Types.ObjectId(),
      name,
      slug: name.toLowerCase().replace(/\s+/g, '-'),
      postcode: 'LS6 1AA',
      town: 'Testtown',
      status: BusinessStatus.ACTIVE,
      categories: [kebab._id],
      location: { type: 'Point', coordinates },
      verificationLevel: VerificationLevel.UNCLAIMED,
      activeOfferCount: 0,
      ...extra,
    });
    const anatolia = place('Anatolia Kebab House', [-1.5734, 53.8188], { reviews: { provider: 'google', rating: 4.4, count: 10 } });
    const leeds = place('Leeds Kebab Co', [-1.5108, 53.8331], { reviews: { provider: 'google', rating: 4.8, count: 90 }, verificationLevel: VerificationLevel.VERIFIED, activeOfferCount: 2 });
    const sheffield = place('Sheffield Kebab Bar', [-1.4701, 53.3792], { reviews: { provider: 'google', rating: 4.6, count: 40 }, activeOfferCount: 1 });
    await app.get<Model<Business>>(getModelToken(Business.name)).collection.insertMany([anatolia, leeds, sheffield]);
    const live = (businessId: Types.ObjectId, extra: Record<string, unknown> = {}) => ({ businessId, title: 'Deal', status: OfferStatus.ACTIVE, endsAt: null, ...extra });
    await offers.collection.insertMany([
      live(leeds._id),
      live(leeds._id),
      live(sheffield._id),
      // Ended but not yet swept by the expiry job: not live
      live(sheffield._id, { endsAt: new Date(Date.now() - 3600_000) }),
    ]);

    const names = async (query: string) => {
      const res = await request(http).get(`/api/businesses?category=kebab-test&${query}`).expect(200);
      return res.body.items.map((b: { name: string }) => b.name);
    };
    expect((await names('')).sort()).toEqual(['Anatolia Kebab House', 'Leeds Kebab Co', 'Sheffield Kebab Bar']);
    expect(await names('verified=true')).toEqual(['Leeds Kebab Co']);
    expect((await names('hasOffers=true')).sort()).toEqual(['Leeds Kebab Co', 'Sheffield Kebab Bar']);
    expect(await names('sort=rating')).toEqual(['Leeds Kebab Co', 'Sheffield Kebab Bar', 'Anatolia Kebab House']);
    expect(await names('sort=offers')).toEqual(['Leeds Kebab Co', 'Sheffield Kebab Bar', 'Anatolia Kebab House']);
    expect(await names('q=anatolia')).toEqual(['Anatolia Kebab House']);

    // Nearest from a postcode across every town, with distances; or only within the area around it
    const nearest = await request(http).get('/api/businesses?category=kebab-test&sort=nearest&from=LS6').expect(200);
    expect(nearest.body.items.map((b: { name: string }) => b.name)).toEqual(['Anatolia Kebab House', 'Leeds Kebab Co', 'Sheffield Kebab Bar']);
    const miles = nearest.body.items.map((b: { distanceMiles: number }) => b.distanceMiles);
    expect(miles[0]).toBeLessThan(1);
    expect(miles[1]).toBeGreaterThan(miles[0]);
    expect(miles[2]).toBeGreaterThan(25);
    expect(nearest.body.total).toBe(3);
    expect(nearest.body.items[0]).not.toHaveProperty('members');
    expect(nearest.body.items[0].categories[0]).toMatchObject({ slug: 'kebab-test' });
    const inArea = await request(http).get('/api/businesses?category=kebab-test&sort=nearest&near=LS6').expect(200);
    expect(inArea.body.items.map((b: { name: string }) => b.name)).toEqual(['Anatolia Kebab House', 'Leeds Kebab Co']);
    expect(inArea.body.total).toBe(2);
    // "Nearest" without a place to measure from falls back to the usual order; an unknown cuisine matches nothing
    expect((await names('sort=nearest')).length).toBe(3);
    const unknown = await request(http).get('/api/businesses?category=no-such-cuisine').expect(200);
    expect(unknown.body.total).toBe(0);

    // Cuisines count live offers, everywhere or near a postcode (from the takeaways shown there)
    const plain = await request(http).get('/api/categories').expect(200);
    expect(plain.body.find((c: { slug: string }) => c.slug === 'kebab-test')).not.toHaveProperty('liveOfferCount');
    const counted = await request(http).get('/api/categories?liveOffers=true').expect(200);
    const countOf = (body: { slug: string; liveOfferCount: number }[], slug: string) => body.find((c) => c.slug === slug)?.liveOfferCount;
    expect(countOf(counted.body, 'kebab-test')).toBe(3);
    expect(countOf(counted.body, sushi.slug)).toBe(0);
    const nearLeeds = await request(http).get('/api/categories?liveOffers=true&near=LS6').expect(200);
    expect(countOf(nearLeeds.body, 'kebab-test')).toBe(2);
  });

  it('shows a takeaway within 4 miles of a postcode, or the distance an admin sets for it', async () => {
    const businesses = app.get<Model<Business>>(getModelToken(Business.name));
    // From the test above: in LS6, about 3 miles away in LS8, and about 30 miles away in Sheffield
    const [leeds, sheffield] = await Promise.all(['leeds-kebab-co', 'sheffield-kebab-bar'].map((slug) => businesses.findOne({ slug }).lean()));
    const setRadius = (id: unknown, miles: unknown, who: Who = 'admin') => request(http).post(`/api/admin/businesses/${id}/search-radius`).set(as(who)).send({ miles });
    const directory = async () => (await request(http).get('/api/businesses?category=kebab-test&near=LS6').expect(200)).body as { items: { name: string }[]; total: number };
    const names = async () => (await directory()).items.map((b) => b.name).sort();
    const search = async (extra = '') => {
      const { body } = await request(http).get(`/api/search/offers?category=kebab-test&postcode=LS6${extra}`).expect(200);
      return { takeaways: body.businesses.map((b: { name: string }) => b.name).sort(), offers: body.count as number };
    };
    const counted = async () =>
      (await request(http).get('/api/categories?liveOffers=true&near=LS6').expect(200)).body.find((c: { slug: string }) => c.slug === 'kebab-test').liveOfferCount;

    expect(await names()).toEqual(['Anatolia Kebab House', 'Leeds Kebab Co']);
    expect(await search()).toEqual({ takeaways: ['Anatolia Kebab House', 'Leeds Kebab Co'], offers: 2 });

    // Admins only, and only a sensible distance; an owner's profile form can't set it
    await setRadius(sheffield!._id, 40, 'moderator').expect(403);
    await setRadius(sheffield!._id, 40, 'owner').expect(403);
    for (const miles of [0, 51, '10', undefined]) await setRadius(sheffield!._id, miles).expect(400);
    await request(http).patch(`/api/businesses/${pro._id}`).set(as('owner')).send({ searchRadiusMiles: 50 }).expect(200);
    expect((await businesses.findById(pro._id).lean())!.searchRadiusMiles).toBeUndefined();

    // Further for one, nearer for another: the directory, the offers and the cuisine's count agree
    await setRadius(sheffield!._id, 40).expect(201);
    await setRadius(leeds!._id, 1).expect(201);
    expect(await names()).toEqual(['Anatolia Kebab House', 'Sheffield Kebab Bar']);
    expect((await directory()).total).toBe(2);
    expect((await directory()).items[0]).not.toHaveProperty('searchRadiusMiles');
    expect(await search()).toEqual({ takeaways: ['Anatolia Kebab House', 'Sheffield Kebab Bar'], offers: 1 });
    expect(await counted()).toBe(1);
    // The visitor's own limit (the app's distance slider) narrows it, and never widens it
    expect((await search('&radiusKm=10')).takeaways).toEqual(['Anatolia Kebab House']);
    expect((await search('&radiusKm=500')).takeaways).toEqual(['Anatolia Kebab House', 'Sheffield Kebab Bar']);

    const detail = await request(http).get(`/api/admin/businesses/${sheffield!._id}`).set(as('admin')).expect(200);
    expect(detail.body).toMatchObject({ business: { searchRadiusMiles: 40 }, defaultSearchRadiusMiles: 4 });

    // Back to the default
    await setRadius(sheffield!._id, null).expect(201);
    await setRadius(leeds!._id, null).expect(201);
    expect((await businesses.findById(sheffield!._id).lean())!.searchRadiusMiles).toBeUndefined();
    expect(await names()).toEqual(['Anatolia Kebab House', 'Leeds Kebab Co']);
    const trail = await audit.find({ targetId: String(sheffield!._id), action: 'business.search_radius_set' }).sort({ createdAt: 1 }).lean();
    expect(trail.map((e) => e.after)).toEqual([{ searchRadiusMiles: 40 }, { searchRadiusMiles: 'default' }]);
  });

  it("merging two listings of one takeaway moves the duplicate's website across, and its offers keep their own link", async () => {
    const businesses = app.get<Model<Business>>(getModelToken(Business.name));
    const sites = app.get<Model<ScrapedWebsite>>(getModelToken(ScrapedWebsite.name));
    // One takeaway imported twice: from its Foodhub website, and from its FeedMeOnline website.
    const listing = (name: string, host: string) => ({
      name,
      slug: name.toLowerCase().replace(/\s+/g, '-'),
      postcode: 'B17 9PP',
      town: 'Birmingham',
      website: `https://${host}/`,
      orderUrl: `https://${host}/order`,
      source: 'import',
      ...deriveBusinessIdentity({ name, postcode: 'B17 9PP' }),
    });
    const [kept, duplicate] = await businesses.create([listing('Caspian Pizza Harborne', 'caspian-foodhub.test'), listing('Caspian Pizza', 'caspian.feedmeonline.test')]);
    const website = (domain: string, businessRef: Types.ObjectId, suggestion?: Types.ObjectId) => ({
      domain,
      registrableDomain: domain,
      seedUrl: `https://${domain}/`,
      authorisationStatus: DomainAuthorisationStatus.AUTHORISED,
      authorisationSource: AuthorisationSource.ADMIN_MANUAL,
      businesses: [
        { branchPath: '/', businessRef, matchStatus: BranchMatchStatus.CONFIRMED, matchSignals: [], suggestions: suggestion ? [{ businessRef: suggestion, score: 60, signals: ['name'] }] : [] },
      ],
    });
    const [, feedme] = await sites.create([website('caspian-foodhub.test', kept._id), website('caspian.feedmeonline.test', duplicate._id, duplicate._id)]);
    const offer = await ActorContext.run({ kind: ActorKind.ADMIN, userId: String(ids.admin), role: Role.SUPER_ADMIN }, () =>
      offers.create({
        businessId: duplicate._id,
        title: '10% off delivery over £20',
        discountType: DiscountType.PERCENT,
        value: 10,
        displayLabel: '10% off',
        redemptionType: RedemptionType.DIRECT_LINK,
        redemptionUrl: 'https://caspian.feedmeonline.test/order',
        status: OfferStatus.ACTIVE,
        origin: OfferOrigin.SCRAPER,
        verification: OfferVerification.UNVERIFIED,
        managedBy: OfferManagedBy.SCRAPER,
        sourceDomain: 'caspian.feedmeonline.test',
        scrapedWebsiteRef: feedme._id,
      }),
    );

    const merged = await request(http).post(`/api/admin/businesses/${duplicate._id}/merge`).set(as('admin')).send({ intoId: String(kept._id) }).expect(201);
    expect(merged.body.moved).toMatchObject({ offers: 1, websites: 1 });
    const site = await sites.findById(feedme._id).lean();
    expect(String(site!.businesses[0].businessRef)).toBe(String(kept._id));
    expect(String(site!.businesses[0].suggestions[0].businessRef)).toBe(String(kept._id));
    const moved = await offers.findById(offer._id).lean();
    expect(String(moved!.businessId)).toBe(String(kept._id));
    expect(moved!.redemptionUrl).toBe('https://caspian.feedmeonline.test/order');
  });
});
