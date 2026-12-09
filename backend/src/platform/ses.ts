import { sha256Hex, signV4 } from './s3';

/**
 * Sends one email through Amazon SES (the v2 SendEmail API), signed with AWS Signature Version 4 like the S3
 * client, so no SDK is needed. The From address (or its domain) must be verified in SES, and a new SES account
 * can only send to verified addresses until AWS grants it production access.
 */
export interface SesConfig {
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export interface SesEmail {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  // e.g. List-Unsubscribe; SES takes printable ASCII only, at most 15 headers
  headers?: Record<string, string>;
}

export const DEFAULT_SES_REGION = 'eu-west-2';

export async function sendSesEmail(config: SesConfig, email: SesEmail): Promise<{ messageId?: string }> {
  // The region goes into the host name, so it must look like one (eu-west-2, us-east-1, ...)
  if (!/^[a-z]{2}(-[a-z]+)+-\d+$/.test(config.region)) throw new Error(`Amazon SES region "${config.region}" is not valid`);
  const url = new URL(`https://email.${config.region}.amazonaws.com/v2/email/outbound-emails`);
  const body = JSON.stringify(sesRequestBody(email));
  const headers = signV4({
    method: 'POST',
    url,
    headers: { 'content-type': 'application/json' },
    payloadHash: sha256Hex(body),
    region: config.region,
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    date: new Date(),
    service: 'ses',
  });
  delete headers.host;
  const res = await fetch(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(10_000) });
  const payload = (await res.json().catch(() => ({}))) as { MessageId?: string; message?: string; Message?: string };
  if (!res.ok) {
    // e.g. "MessageRejected: Email address is not verified."
    const type = res.headers.get('x-amzn-errortype')?.split(':')[0];
    const message = payload.message || payload.Message || `responded ${res.status}`;
    throw new Error(`Amazon SES ${type ? `${type}: ` : ''}${message}`);
  }
  return { messageId: payload.MessageId };
}

export function sesRequestBody(email: SesEmail) {
  return {
    FromEmailAddress: formatFrom(email.from),
    Destination: { ToAddresses: [email.to] },
    Content: {
      Simple: {
        Subject: { Data: email.subject, Charset: 'UTF-8' },
        Body: {
          Text: { Data: email.text, Charset: 'UTF-8' },
          Html: { Data: email.html, Charset: 'UTF-8' },
        },
        ...(email.headers ? { Headers: Object.entries(email.headers).map(([Name, Value]) => ({ Name, Value })) } : {}),
      },
    },
  };
}

/**
 * SES takes the From address as it would appear in the header, so a display name with accents or emoji must be
 * MIME-encoded, and one with punctuation (a comma, a full stop) must be quoted. Admins edit it in Settings.
 */
export function formatFrom(from: string): string {
  const match = /^\s*(.*?)\s*<\s*([^<>\s]+)\s*>\s*$/.exec(from);
  if (!match) return from.trim();
  const name = match[1].replace(/^"(.*)"$/, '$1').replace(/\\(.)/g, '$1').trim();
  const address = match[2];
  if (!name) return address;
  if (/[^\x20-\x7e]/.test(name)) return `=?UTF-8?B?${Buffer.from(name, 'utf8').toString('base64')}?= <${address}>`;
  if (/[()<>[\]:;@\\,."]/.test(name)) return `"${name.replace(/(["\\])/g, '\\$1')}" <${address}>`;
  return `${name} <${address}>`;
}
