import { createHash } from 'node:crypto';
import { signV4 } from '../../src/platform/s3';
import { formatFrom, sendSesEmail } from '../../src/platform/ses';

const config = { region: 'eu-west-2', accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY' };
const email = { from: 'TruOffers <hello@truoffers.co.uk>', to: 'marco@example.com', subject: 'Your offer is live – £5 off', text: 'Hello', html: '<p>Hello</p>' };

describe('Amazon SES email', () => {
  const realFetch = global.fetch;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
  });
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('signs for services other than S3 as the AWS test suite does (get-vanilla)', () => {
    const headers = signV4({
      method: 'GET',
      url: new URL('https://example.amazonaws.com/'),
      headers: {},
      payloadHash: createHash('sha256').update('').digest('hex'),
      region: 'us-east-1',
      accessKeyId: 'AKIDEXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
      date: new Date('2015-08-30T12:36:00Z'),
      service: 'service',
    });
    expect(headers.authorization).toBe(
      'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31',
    );
  });

  it('posts a signed SendEmail request to the region and returns the message id', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ MessageId: '0102018c-abc' }), { status: 200 }));
    const result = await sendSesEmail(config, { ...email, headers: { 'List-Unsubscribe': '<https://truoffers.test/u/1>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });

    expect(result).toEqual({ messageId: '0102018c-abc' });
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit & { headers: Record<string, string> }];
    expect(url.toString()).toBe('https://email.eu-west-2.amazonaws.com/v2/email/outbound-emails');
    expect(init.method).toBe('POST');
    expect(init.headers.authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/\d{8}\/eu-west-2\/ses\/aws4_request, SignedHeaders=content-type;host;x-amz-date, Signature=[0-9a-f]{64}$/,
    );
    expect(init.headers.host).toBeUndefined();
    expect(JSON.parse(init.body as string)).toEqual({
      FromEmailAddress: 'TruOffers <hello@truoffers.co.uk>',
      Destination: { ToAddresses: ['marco@example.com'] },
      Content: {
        Simple: {
          Subject: { Data: 'Your offer is live – £5 off', Charset: 'UTF-8' },
          Body: { Text: { Data: 'Hello', Charset: 'UTF-8' }, Html: { Data: '<p>Hello</p>', Charset: 'UTF-8' } },
          Headers: [
            { Name: 'List-Unsubscribe', Value: '<https://truoffers.test/u/1>' },
            { Name: 'List-Unsubscribe-Post', Value: 'List-Unsubscribe=One-Click' },
          ],
        },
      },
    });
  });

  it('leaves Headers out when there are none', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ MessageId: 'm' }), { status: 200 }));
    await sendSesEmail(config, email);
    const body = JSON.parse((fetchMock.mock.calls[0] as [URL, RequestInit])[1].body as string);
    expect(body.Content.Simple).not.toHaveProperty('Headers');
  });

  it('reports why SES refused an email', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ message: 'Email address is not verified. The following identities failed the check in region EU-WEST-2: hello@truoffers.co.uk' }), {
        status: 400,
        headers: { 'x-amzn-ErrorType': 'MessageRejected:http://internal.amazon.com/coral/com.amazonaws.sesv2/' },
      }),
    );
    await expect(sendSesEmail(config, email)).rejects.toThrow('Amazon SES MessageRejected: Email address is not verified.');
  });

  it('refuses a region that is not one, without sending', async () => {
    await expect(sendSesEmail({ ...config, region: 'evil.example.com/x' }, email)).rejects.toThrow('not valid');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('encodes or quotes the From display name as SES needs', () => {
    expect(formatFrom('TruOffers <hello@truoffers.co.uk>')).toBe('TruOffers <hello@truoffers.co.uk>');
    expect(formatFrom('hello@truoffers.co.uk')).toBe('hello@truoffers.co.uk');
    expect(formatFrom('<hello@truoffers.co.uk>')).toBe('hello@truoffers.co.uk');
    expect(formatFrom('TruOffers.co.uk <hello@truoffers.co.uk>')).toBe('"TruOffers.co.uk" <hello@truoffers.co.uk>');
    expect(formatFrom('"TruOffers, Leeds" <hello@truoffers.co.uk>')).toBe('"TruOffers, Leeds" <hello@truoffers.co.uk>');
    expect(formatFrom('Café Offers <hello@truoffers.co.uk>')).toBe(`=?UTF-8?B?${Buffer.from('Café Offers').toString('base64')}?= <hello@truoffers.co.uk>`);
  });
});
