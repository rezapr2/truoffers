import { HttpException } from '@nestjs/common';
import { PhoneVerificationService } from '../../src/platform/phone-verification.service';
import type { SettingsService } from '../../src/platform/settings.service';

/** What the claim pages get back when Twilio can't send the code. Nothing here reaches Twilio. */
describe('PhoneVerificationService with Twilio', () => {
  const service = new PhoneVerificationService({ secret: (name: string) => Promise.resolve(`test-${name}`) } as unknown as SettingsService);
  const env = process.env.NODE_ENV;
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    // Under "test" the service makes its own codes instead of asking Twilio
    process.env.NODE_ENV = 'development';
    fetchMock = jest.spyOn(global, 'fetch');
  });
  afterEach(() => {
    process.env.NODE_ENV = env;
    fetchMock.mockRestore();
  });

  const answer = (status: number, body: object) => fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));
  const failure = async (channel: 'sms' | 'call') => {
    const err = await service.start('+441214960101', channel).then(
      () => null,
      (e: HttpException) => e,
    );
    expect(err).toBeInstanceOf(HttpException);
    const body = err!.getResponse() as { message: string; code?: string };
    return { status: err!.getStatus(), message: body.message, code: body.code };
  };

  it.each(['sms', 'call'] as const)('asks Twilio for a code by %s', async (channel) => {
    answer(201, { status: 'pending' });
    await expect(service.start('+441214960101', channel)).resolves.toEqual({ mode: 'twilio' });
    const form = new URLSearchParams((fetchMock.mock.calls[0][1] as RequestInit).body as string);
    expect(Object.fromEntries(form)).toEqual({ To: '+441214960101', Channel: channel });
  });

  it('says a landline can’t get texts, so the page can offer the call', async () => {
    answer(400, { code: 60205, message: 'SMS is not supported by landline phone number' });
    expect(await failure('sms')).toEqual({ status: 400, code: 'landline', message: expect.stringMatching(/can’t get text messages.*call/) });
  });

  it.each([
    ['refuses the number', 400, 60200],
    ['blocks the destination', 403, 60410],
    ['has no such service', 404, 20404],
    ['is down', 500, undefined],
  ])('offers the call when a text fails because Twilio %s', async (_why, status, code) => {
    answer(status, { code, message: 'nope' });
    expect(await failure('sms')).toEqual({ status: 503, code: 'text_failed', message: expect.stringMatching(/couldn’t send a text.*call/) });
  });

  it('offers the call when Twilio doesn’t answer at all', async () => {
    fetchMock.mockRejectedValue(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
    expect(await failure('sms')).toMatchObject({ status: 503, code: 'text_failed' });
  });

  it('doesn’t offer another call when the call itself fails', async () => {
    answer(400, { code: 60200, message: 'nope' });
    expect(await failure('call')).toEqual({ status: 503, code: undefined, message: expect.stringMatching(/couldn’t call.*contact us/) });
  });

  it('asks for a pause, not a call, when a number has had too many codes', async () => {
    answer(429, { code: 60203, message: 'Max send attempts reached' });
    expect(await failure('sms')).toMatchObject({ status: 400, message: 'Too many attempts. Please wait a few minutes.' });
  });

  it('takes a used-up code as wrong, and an outage as an outage', async () => {
    answer(404, { code: 20404 });
    await expect(service.check('+441214960101', '123456')).resolves.toBe(false);
    answer(200, { status: 'approved' });
    await expect(service.check('+441214960101', '123456')).resolves.toBe(true);
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    await expect(service.check('+441214960101', '123456')).rejects.toMatchObject({ status: 503 });
  });
});
