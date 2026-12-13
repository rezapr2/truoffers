import { generateKeyPairSync } from 'node:crypto';
import { decodeJwt, decodeProtectedHeader } from 'jose';
import { AppPushMessage, FcmService, parseServiceAccount } from '../../src/platform/fcm.service';
import { isQuietHours, milesAway, ukDay } from '../../src/platform/nearby-alerts.service';

const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const ACCOUNT = { type: 'service_account', project_id: 'truoffers-test', client_email: 'push@truoffers-test.iam.gserviceaccount.com', private_key: privateKey };

const MESSAGE: AppPushMessage = {
  title: '20% off at Bella Napoli',
  body: 'Any large pizza · 0.8 miles away',
  channel: 'nearby_offers',
  tag: 'offer-abc',
  data: { type: 'offer', offerId: 'abc', url: '/offer/abc-pizza' },
};

type Call = { url: string; init: RequestInit };

/** An FcmService with the service account set, a fake device model and a scripted transport. */
function setup(replies: (call: Call) => Response | Promise<Response>) {
  const previous = process.env.FIREBASE_SERVICE_ACCOUNT;
  process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify(ACCOUNT);
  const devices = {
    deleteOne: jest.fn().mockResolvedValue({ deletedCount: 1 }),
    updateMany: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
  };
  const fcm = new FcmService(devices as never);
  process.env.FIREBASE_SERVICE_ACCOUNT = previous;
  const calls: Call[] = [];
  fcm.transport = async (url, init) => {
    const call = { url, init };
    calls.push(call);
    return replies(call);
  };
  return { fcm, devices, calls };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const tokenReply = () => json(200, { access_token: 'ya29.test', expires_in: 3600 });
const isTokenCall = (call: Call) => call.url === 'https://oauth2.googleapis.com/token';
const sentTo = (call: Call) => JSON.parse(String(call.init.body)).message.fid as string;

describe('Firebase service account', () => {
  it('reads the key file as JSON or base64, and refuses anything else', () => {
    expect(parseServiceAccount(JSON.stringify(ACCOUNT))).toMatchObject({ project_id: 'truoffers-test' });
    expect(parseServiceAccount(Buffer.from(JSON.stringify(ACCOUNT)).toString('base64'))).toMatchObject({ client_email: ACCOUNT.client_email });
    expect(parseServiceAccount('')).toBeNull();
    expect(parseServiceAccount(undefined)).toBeNull();
    expect(parseServiceAccount('{"project_id":"x"}')).toBeNull();
    expect(parseServiceAccount('not json')).toBeNull();
  });

  it('is off without a key: nothing is sent', async () => {
    const previous = process.env.FIREBASE_SERVICE_ACCOUNT;
    delete process.env.FIREBASE_SERVICE_ACCOUNT;
    const fcm = new FcmService({} as never);
    process.env.FIREBASE_SERVICE_ACCOUNT = previous;
    fcm.transport = jest.fn();
    expect(fcm.enabled).toBe(false);
    expect(await fcm.send(['token-aaaaaaaaaaaaaaaaaaaa'], MESSAGE)).toEqual([]);
    expect(fcm.transport).not.toHaveBeenCalled();
  });
});

describe('FCM HTTP v1 sending', () => {
  it('signs in once with a JWT from the service account and sends one message per phone, by installation ID', async () => {
    const { fcm, devices, calls } = setup((call) => (isTokenCall(call) ? tokenReply() : json(200, { name: 'projects/truoffers-test/messages/1' })));

    const sent = await fcm.send(['token-one-aaaaaaaaaaaaaaaa', 'token-two-aaaaaaaaaaaaaaaa', 'token-one-aaaaaaaaaaaaaaaa'], MESSAGE);

    expect(sent.sort()).toEqual(['token-one-aaaaaaaaaaaaaaaa', 'token-two-aaaaaaaaaaaaaaaa']);
    const tokenCalls = calls.filter(isTokenCall);
    expect(tokenCalls).toHaveLength(1);
    const form = new URLSearchParams(String(tokenCalls[0].init.body));
    expect(form.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer');
    const assertion = form.get('assertion')!;
    expect(decodeProtectedHeader(assertion)).toMatchObject({ alg: 'RS256', typ: 'JWT' });
    expect(decodeJwt(assertion)).toMatchObject({
      iss: ACCOUNT.client_email,
      sub: ACCOUNT.client_email,
      aud: 'https://oauth2.googleapis.com/token',
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
    });

    const sends = calls.filter((c) => !isTokenCall(c));
    expect(sends).toHaveLength(2);
    expect(sends[0].url).toBe('https://fcm.googleapis.com/v1/projects/truoffers-test/messages:send');
    expect((sends[0].init.headers as Record<string, string>).Authorization).toBe('Bearer ya29.test');
    expect(JSON.parse(String(sends[0].init.body)).message).toEqual({
      fid: expect.any(String),
      notification: { title: MESSAGE.title, body: MESSAGE.body },
      data: MESSAGE.data,
      android: {
        priority: 'HIGH',
        ttl: '86400s',
        collapse_key: 'offer-abc',
        notification: { channel_id: 'nearby_offers', color: '#0F7048', tag: 'offer-abc' },
      },
    });
    expect(devices.updateMany).toHaveBeenCalledWith({ installationId: { $in: expect.arrayContaining(sent) } }, { $set: { lastSentAt: expect.any(Date) } });
    expect(devices.deleteOne).not.toHaveBeenCalled();
  });

  it('personalises each message when given a function', async () => {
    const { fcm, calls } = setup((call) => (isTokenCall(call) ? tokenReply() : json(200, {})));
    await fcm.send(['token-one-aaaaaaaaaaaaaaaa', 'token-two-aaaaaaaaaaaaaaaa'], (id) => ({ ...MESSAGE, body: `for ${id.slice(6, 9)}` }));
    const bodies = calls.filter((c) => !isTokenCall(c)).map((c) => JSON.parse(String(c.init.body)).message.notification.body);
    expect(bodies.sort()).toEqual(['for one', 'for two']);
  });

  it('forgets phones FCM says are gone, and only those', async () => {
    const { fcm, devices } = setup((call) => {
      if (isTokenCall(call)) return tokenReply();
      const token = sentTo(call);
      if (token.startsWith('gone')) return json(404, { error: { status: 'NOT_FOUND', details: [{ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode: 'UNREGISTERED' }] } });
      if (token.startsWith('badtoken')) return json(400, { error: { status: 'INVALID_ARGUMENT', message: 'The registration token is not a valid FCM registration token' } });
      if (token.startsWith('other')) return json(403, { error: { status: 'PERMISSION_DENIED', details: [{ errorCode: 'SENDER_ID_MISMATCH' }] } });
      return json(200, {});
    });
    const sent = await fcm.send(['gone-aaaaaaaaaaaaaaaaaaaaa', 'badtoken-aaaaaaaaaaaaaaaaa', 'other-aaaaaaaaaaaaaaaaaaaa', 'fine-aaaaaaaaaaaaaaaaaaaaa'], MESSAGE);
    expect(sent).toEqual(['fine-aaaaaaaaaaaaaaaaaaaaa']);
    expect(devices.deleteOne.mock.calls.map(([filter]) => filter.installationId).sort()).toEqual(['badtoken-aaaaaaaaaaaaaaaaa', 'gone-aaaaaaaaaaaaaaaaaaaaa', 'other-aaaaaaaaaaaaaaaaaaaa']);
  });

  it('never deletes phones because of a problem with the message itself or the service', async () => {
    const { fcm, devices } = setup((call) => {
      if (isTokenCall(call)) return tokenReply();
      const token = sentTo(call);
      if (token.startsWith('payload')) return json(400, { error: { status: 'INVALID_ARGUMENT', message: 'Invalid value at message.android.ttl' } });
      if (token.startsWith('busy')) return json(503, { error: { status: 'UNAVAILABLE', details: [{ errorCode: 'UNAVAILABLE' }] } });
      throw new Error('socket hang up');
    });
    const sent = await fcm.send(['payload-aaaaaaaaaaaaaaaaaa', 'busy-aaaaaaaaaaaaaaaaaaaaa', 'network-aaaaaaaaaaaaaaaaaa'], MESSAGE);
    expect(sent).toEqual([]);
    expect(devices.deleteOne).not.toHaveBeenCalled();
  });

  it('gets a new access token once when FCM refuses the current one', async () => {
    let refused = false;
    const { fcm, calls } = setup((call) => {
      if (isTokenCall(call)) return tokenReply();
      if (!refused) {
        refused = true;
        return json(401, { error: { status: 'UNAUTHENTICATED' } });
      }
      return json(200, {});
    });
    expect(await fcm.send(['token-one-aaaaaaaaaaaaaaaa'], MESSAGE)).toEqual(['token-one-aaaaaaaaaaaaaaaa']);
    expect(calls.filter(isTokenCall)).toHaveLength(2);
  });

  it('sends nothing, without throwing, when Firebase sign-in fails', async () => {
    const { fcm, devices } = setup((call) => (isTokenCall(call) ? json(400, { error: 'invalid_grant', error_description: 'Invalid JWT Signature.' }) : json(200, {})));
    await expect(fcm.send(['token-one-aaaaaaaaaaaaaaaa'], MESSAGE)).resolves.toEqual([]);
    expect(devices.deleteOne).not.toHaveBeenCalled();
  });
});

describe('nearby alert helpers', () => {
  it('keeps quiet from 22:00 to 09:00 UK time, in summer and winter', () => {
    // BST (UTC+1)
    expect(isQuietHours(new Date('2026-07-01T20:59:00Z'))).toBe(false); // 21:59 UK
    expect(isQuietHours(new Date('2026-07-01T21:00:00Z'))).toBe(true); // 22:00 UK
    expect(isQuietHours(new Date('2026-07-02T07:59:00Z'))).toBe(true); // 08:59 UK
    expect(isQuietHours(new Date('2026-07-02T08:00:00Z'))).toBe(false); // 09:00 UK
    // GMT
    expect(isQuietHours(new Date('2026-12-12T21:30:00Z'))).toBe(false);
    expect(isQuietHours(new Date('2026-12-12T22:00:00Z'))).toBe(true);
    expect(isQuietHours(new Date('2026-12-12T09:00:00Z'))).toBe(false);
  });

  it('counts the daily limit by UK date', () => {
    expect(ukDay(new Date('2026-07-01T23:30:00Z'))).toBe('2026-07-02'); // 00:30 BST
    expect(ukDay(new Date('2026-12-12T23:30:00Z'))).toBe('2026-12-12');
  });

  it('says how far away in miles', () => {
    expect(milesAway(1609.344)).toBe('1 mile away');
    expect(milesAway(1300)).toBe('0.8 miles away');
    expect(milesAway(10)).toBe('0.1 miles away');
    expect(milesAway(5150)).toBe('3.2 miles away');
  });
});
