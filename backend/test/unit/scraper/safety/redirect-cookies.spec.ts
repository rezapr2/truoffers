import { RedirectCookies } from '../../../../src/scraper/safety/redirect-cookies';

const HTTPS = new URL('https://pizza.test/');
const HTTP = new URL('http://pizza.test/Home');

describe('cookies kept while one request is redirected', () => {
  let cookies: RedirectCookies;
  beforeEach(() => {
    cookies = new RedirectCookies();
  });

  it('gives a host back what it set, the newest value of each', () => {
    cookies.store(HTTPS, ['session=abc; path=/; HttpOnly', 'node=a']);
    cookies.store(HTTPS, ['session=def==; path=/']);
    expect(cookies.headerFor(HTTPS)).toBe('session=def==; node=a');
  });

  it('keeps Secure cookies to https, through a hop over http', () => {
    cookies.store(HTTPS, ['session=abc; Secure', 'node=a']);
    expect(cookies.headerFor(HTTP)).toBe('node=a');
    expect(cookies.headerFor(HTTPS)).toBe('session=abc; node=a');
  });

  it('never gives them to another host, a subdomain included', () => {
    cookies.store(HTTPS, ['session=abc; Domain=pizza.test']);
    expect(cookies.headerFor(new URL('https://www.pizza.test/'))).toBeUndefined();
    expect(cookies.headerFor(new URL('https://elsewhere.test/'))).toBeUndefined();
  });

  it('forgets a cookie the site deletes', () => {
    cookies.store(HTTPS, ['a=1', 'b=2', 'c=3']);
    cookies.store(HTTPS, ['a=; Max-Age=0', 'b=; Expires=Thu, 01 Jan 1970 00:00:01 GMT', 'c=4; Max-Age=60; Expires=Thu, 01 Jan 1970 00:00:01 GMT']);
    expect(cookies.headerFor(HTTPS)).toBe('c=4');
  });

  it('ignores malformed cookies, and limits how many and how much it sends back', () => {
    cookies.store(HTTPS, ['novalue', '=x', 'bad name=1', 'bell=\x07']);
    expect(cookies.headerFor(HTTPS)).toBeUndefined();
    cookies.store(HTTPS, Array.from({ length: 100 }, (_, i) => `c${i}=1`));
    expect(cookies.headerFor(HTTPS)!.split('; ')).toHaveLength(30);
    cookies.store(HTTPS, [`c0=${'x'.repeat(9000)}`]);
    expect(cookies.headerFor(HTTPS)).toBeUndefined();
  });
});
