import { JwtService } from '@nestjs/jwt';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import { Connection, Model, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { Role } from '../../src/common/enums';
import { AppPushMessage, FcmService } from '../../src/platform/fcm.service';
import { NearbyAlertsService } from '../../src/platform/nearby-alerts.service';
import { NotificationsService } from '../../src/platform/notifications.service';
import { PushService } from '../../src/platform/push.service';
import { AppDevice } from '../../src/schemas/app-device.schema';
import { Category } from '../../src/schemas/category.schema';
import { User } from '../../src/schemas/user.schema';

// Firebase installation IDs (22 URL-safe base64 characters)
const FID = 'cAbCdEfGhIjKlMnOpQr_-1';
const NEW_FID = 'dZyXwVuTsRqPoNmLkJiH_2';
const OLD_FID = 'eOlDrEcOrDwItHnOaPpX_3';
const SHOP_FID = 'fShOpOwNeRsPhOnEaBcD_4';

/**
 * The Android app's phones: they register with or without an account, carry their own area and preferences for
 * "new offers near you", link to the person signed in on them, and can be forgotten.
 */
describe('Android app devices', () => {
  let app: NestExpressApplication;
  let http: Server;
  let devices: Model<AppDevice>;
  let users: Model<User>;
  let categories: Model<Category>;
  let customerToken: string;
  let ownerToken: string;
  let customerId: string;
  let ownerId: string;

  // The device routes allow 20 requests a minute per IP; each call here comes from its own address
  let ip = 0;
  const from = () => `10.1.${Math.floor(++ip / 250)}.${ip % 250}`;
  const put = (body: object, bearer?: string) => {
    const req = request(http).put('/api/app/devices').set('X-Forwarded-For', from());
    return (bearer ? req.set('Authorization', `Bearer ${bearer}`) : req).send(body);
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true, logger: ['error'] }));
    const connection = app.get<Connection>(getConnectionToken());
    await connection.dropDatabase();
    await Promise.all(Object.values(connection.models).map((m) => m.syncIndexes()));
    await app.listen(0, '127.0.0.1');
    http = app.getHttpServer();
    devices = app.get(getModelToken(AppDevice.name));
    users = app.get(getModelToken(User.name));
    categories = app.get(getModelToken(Category.name));

    await categories.insertMany([
      { name: 'Pizza', slug: 'pizza' },
      { name: 'Indian', slug: 'indian' },
    ]);
    const [customer, owner] = await users.insertMany([
      { name: 'Cara', email: 'cara@customer.test', role: Role.CUSTOMER },
      { name: 'Owen', email: 'owen@shop.test', role: Role.BUSINESS_OWNER, passwordHash: 'x' },
    ]);
    customerId = String(customer._id);
    ownerId = String(owner._id);
    const jwt = app.get(JwtService);
    customerToken = jwt.sign({ sub: customerId, email: customer.email, role: Role.CUSTOMER, name: customer.name });
    ownerToken = jwt.sign({ sub: String(owner._id), email: owner.email, role: Role.BUSINESS_OWNER, name: owner.name });
  });

  afterAll(async () => {
    await app?.close();
  });

  it('registers a phone without an account, keeping only a rounded position', async () => {
    const res = await put({
      installationId: FID,
      lat: 53.801234,
      lng: -1.548765,
      area: 'ls1',
      radiusMiles: 3,
      cuisines: ['pizza', 'indian', 'no-such-cuisine'],
      nearbyAlerts: true,
      followAlerts: false,
      appVersion: '1.0.0',
      device: 'Pixel 9',
    }).expect(200);
    expect(res.body).toEqual({
      registered: true,
      linked: false,
      pushEnabled: false,
      area: 'LS1',
      radiusMiles: 3,
      cuisines: ['pizza', 'indian', 'no-such-cuisine'],
      nearbyAlerts: true,
      followAlerts: false,
    });
    const saved = await devices.findOne({ installationId: FID }).lean();
    expect(saved?.location?.coordinates).toEqual([-1.55, 53.8]);
    expect(saved?.categoryIds).toHaveLength(2);
    expect(saved?.userId).toBeUndefined();
    expect(saved).toMatchObject({ platform: 'android', appVersion: '1.0.0', device: 'Pixel 9' });
  });

  it('links the phone to whoever is signed in, and unlinks it when they sign out', async () => {
    const signedIn = await put({ installationId: FID, lat: 53.8, lng: -1.55 }, customerToken).expect(200);
    expect(signedIn.body.linked).toBe(true);
    expect(String((await devices.findOne({ installationId: FID }).lean())?.userId)).toBe(customerId);
    // Settings not sent go back to their defaults: the app always sends its whole state
    expect(signedIn.body).toMatchObject({ radiusMiles: 5, cuisines: [], nearbyAlerts: true, followAlerts: true });

    const signedOut = await put({ installationId: FID, lat: 53.8, lng: -1.55 }).expect(200);
    expect(signedOut.body.linked).toBe(false);
    expect((await devices.findOne({ installationId: FID }).lean())?.userId).toBeUndefined();
  });

  it('treats an expired or broken session as signed out, so the app can tell', async () => {
    const res = await put({ installationId: FID }, 'not-a-real-session').expect(200);
    expect(res.body.linked).toBe(false);
  });

  it('forgets the area when none is chosen, so no nearby alerts go to it', async () => {
    await put({ installationId: FID }).expect(200);
    const saved = await devices.findOne({ installationId: FID }).lean();
    expect(saved?.location).toBeUndefined();
    expect(saved?.area).toBeUndefined();
  });

  it('replaces the old record when Firebase gives the phone a new installation ID', async () => {
    await put({ installationId: NEW_FID, previousInstallationId: FID, lat: 53.8, lng: -1.55 }).expect(200);
    expect(await devices.countDocuments({ installationId: FID })).toBe(0);
    expect(await devices.countDocuments({ installationId: NEW_FID })).toBe(1);
  });

  it('refuses malformed requests', async () => {
    await put({ installationId: 'short' }).expect(400);
    await put({ installationId: 'has spaces in it and is long enough' }).expect(400);
    await put({ token: FID }).expect(400);
    await put({ installationId: NEW_FID, radiusMiles: 50 }).expect(400);
    await put({ installationId: NEW_FID, lat: 53.8 }).expect(400);
    await put({ installationId: NEW_FID, lat: 123, lng: 0 }).expect(400);
    await put({ installationId: NEW_FID, cuisines: ['Pizza!'] }).expect(400);
    await put({ installationId: NEW_FID, cuisines: 'pizza' }).expect(400);
  });

  it('refuses a long area and ignores one that is not a postcode district', async () => {
    await put({ installationId: NEW_FID, lat: 53.8, lng: -1.55, area: '$where' }).expect(400);
    const res = await put({ installationId: NEW_FID, lat: 53.8, lng: -1.55, area: 'ZZZ' }).expect(200);
    expect(res.body.area).toBeNull();
  });

  it('forgets a phone on request', async () => {
    await request(http).delete('/api/app/devices').set('X-Forwarded-For', from()).send({ installationId: NEW_FID }).expect(200, { forgotten: true });
    expect(await devices.countDocuments({ installationId: NEW_FID })).toBe(0);
  });

  it('renews a customer session, and only a customer session', async () => {
    const renewed = await request(http).post('/api/auth/session/renew').set('X-Forwarded-For', from()).set('Authorization', `Bearer ${customerToken}`).expect(201);
    expect(renewed.body.accessToken).toBeTruthy();
    expect(renewed.body.user).toMatchObject({ id: customerId, role: Role.CUSTOMER });
    await request(http).get('/api/auth/me').set('X-Forwarded-For', from()).set('Authorization', `Bearer ${renewed.body.accessToken}`).expect(200);

    await request(http).post('/api/auth/session/renew').set('X-Forwarded-For', from()).set('Authorization', `Bearer ${ownerToken}`).expect(403);
    await request(http).post('/api/auth/session/renew').set('X-Forwarded-For', from()).expect(401);
  });

  it("keeps the business app's phones apart from the customers' app", async () => {
    // It has no place or offer alerts, whatever it sends
    const res = await put({ installationId: SHOP_FID, app: 'business', lat: 53.8, lng: -1.55, area: 'LS1', cuisines: ['pizza'], nearbyAlerts: true, followAlerts: true, device: 'Pixel 9' }, ownerToken).expect(200);
    expect(res.body).toMatchObject({ linked: true, area: null, cuisines: [], nearbyAlerts: false, followAlerts: false });
    const saved = await devices.findOne({ installationId: SHOP_FID }).lean();
    expect(saved).toMatchObject({ app: 'business', device: 'Pixel 9' });
    expect(saved?.location).toBeUndefined();
    await put({ installationId: SHOP_FID, app: 'admin' }, ownerToken).expect(400);

    // An app that doesn't say which it is is the customers'
    await put({ installationId: FID, lat: 53.8, lng: -1.55 }, ownerToken).expect(200);
    expect((await devices.findOne({ installationId: FID }).lean())?.app).toBe('customer');
  });

  it("sends the owner's messages to the business app only, and customers' alerts to the other one only", async () => {
    const sends: { ids: string[]; message: AppPushMessage }[] = [];
    const fcm = app.get(FcmService);
    const enabled = jest.spyOn(fcm, 'enabled', 'get').mockReturnValue(true);
    const send = jest.spyOn(fcm, 'send').mockImplementation(async (ids, message) => {
      sends.push({ ids, message: typeof message === 'function' ? message(ids[0]) : message });
      return ids;
    });
    // A record from before there were two apps doesn't say which one it is
    await devices.collection.insertOne({ installationId: OLD_FID, userId: new Types.ObjectId(ownerId), nearbyAlerts: true, followAlerts: true, radiusMiles: 5, cuisines: [], categoryIds: [], location: { type: 'Point', coordinates: [-1.55, 53.8] } });
    // Even one left with its alerts on
    await devices.collection.updateOne({ installationId: SHOP_FID }, { $set: { nearbyAlerts: true, followAlerts: true, location: { type: 'Point', coordinates: [-1.55, 53.8] } } });

    const businessId = new Types.ObjectId();
    await app.get(NotificationsService).notifyUsers([ownerId], { type: 'offer_approved', title: 'Your offer is live', body: '20% off', link: '/dashboard/offers', businessId });
    for (let i = 0; i < 50 && sends.length === 0; i++) await new Promise((done) => setTimeout(done, 20));
    expect(sends).toEqual([{ ids: [SHOP_FID], message: { title: 'Your offer is live', body: '20% off', channel: 'business_updates', data: { link: '/dashboard/offers', businessId: String(businessId) } } }]);

    sends.length = 0;
    await app.get(PushService).sendToUser(ownerId, { title: 'New offer', body: 'x', url: '/offer/1' });
    expect(sends[0].ids.sort()).toEqual([FID, OLD_FID].sort());
    expect([...(await app.get(PushService).usersWithDevices([new Types.ObjectId(ownerId)]))]).toEqual([ownerId]);
    const near = await app.get(NearbyAlertsService).recipients([-1.55, 53.8], [], 5);
    expect(near.map((d) => d.installationId).sort()).toEqual([FID, OLD_FID].sort());

    send.mockRestore();
    enabled.mockRestore();
    await devices.deleteMany({ installationId: { $in: [FID, OLD_FID, SHOP_FID] } });
  });

  it("deleting the account deletes the person's phones too", async () => {
    await put({ installationId: FID, lat: 53.8, lng: -1.55 }, customerToken).expect(200);
    await put({ installationId: NEW_FID, lat: 53.8, lng: -1.55 }).expect(200);
    await request(http).delete('/api/users/me').set('X-Forwarded-For', from()).set('Authorization', `Bearer ${customerToken}`).send({ confirm: 'DELETE' }).expect(200);
    expect(await devices.countDocuments({ installationId: FID })).toBe(0);
    // Someone else's phone stays
    expect(await devices.countDocuments({ installationId: NEW_FID })).toBe(1);
  });
});
