import { safeEqual, signValue } from './crypto';
import { siteUrl } from './email.service';

/** marketing: campaign texts (marketingSms). alerts: new offers from followed takeaways (offerAlertsSms). */
export type TextKind = 'marketing' | 'alerts';

const CODES: Record<TextKind, string> = { marketing: 'm', alerts: 'a' };
// Letters and digits only: phones often leave a "-" or "_" at the end of a link out of it
const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE = BigInt(ALPHABET.length);
const ID_HEX = 24;
const SIGNATURE_HEX = 14; // 56 bits: guessing one only turns off someone's texts
const DIGITS = 26; // enough for the id and the signature, so every token has the same length

const signature = (kind: TextKind, userId: string) =>
  Buffer.from(signValue(`unsubscribe-text:${kind}`, userId), 'base64url').toString('hex').slice(0, SIGNATURE_HEX);

/** The token in /u/<token>: which texts, then the user id and a signature as one base-62 number. */
export function textOptOutToken(userId: string, kind: TextKind): string {
  let n = BigInt(`0x${userId}${signature(kind, userId)}`);
  let digits = '';
  for (let i = 0; i < DIGITS; i++) {
    digits = ALPHABET[Number(n % BASE)] + digits;
    n /= BASE;
  }
  return CODES[kind] + digits;
}

/** Who a token is for and which texts it stops, or null when it isn't one of ours. */
export function readTextOptOutToken(token: string): { userId: string; kind: TextKind } | null {
  const kind = (Object.keys(CODES) as TextKind[]).find((k) => CODES[k] === token[0]);
  if (!kind || token.length !== DIGITS + 1 || !/^[0-9A-Za-z]+$/.test(token)) return null;
  let n = 0n;
  for (const digit of token.slice(1)) n = n * BASE + BigInt(ALPHABET.indexOf(digit));
  const hex = n.toString(16).padStart(ID_HEX + SIGNATURE_HEX, '0');
  if (hex.length !== ID_HEX + SIGNATURE_HEX) return null;
  const userId = hex.slice(0, ID_HEX);
  return safeEqual(hex.slice(ID_HEX), signature(kind, userId)) ? { userId, kind } : null;
}

/**
 * Ends every text people can opt out of. A link rather than "Reply STOP": nobody can reply to a sender name such
 * as "TruOffers", and a STOP sent to a number would only reach Twilio, not the consent kept here. Short, because
 * texts are charged per part (160 characters, or 153 each in a longer one).
 */
export function textOptOut(userId: string, kind: TextKind): string {
  return ` Unsubscribe: ${siteUrl(`/u/${textOptOutToken(userId, kind)}`)}`;
}
