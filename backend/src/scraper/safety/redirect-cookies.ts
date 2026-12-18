const MAX_COOKIES_PER_HOST = 30;
const MAX_HEADER_CHARS = 8 * 1024;
const NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
// Printable ASCII: nothing that could end or split the header.
const VALUE = /^[\x20-\x7e]*$/;

interface StoredCookie {
  value: string;
  secure: boolean;
}

/**
 * The cookies a website sets while it redirects one request. Some sites (Mealzo's, on ASP.NET) start a session on
 * the first visit and redirect until the visitor sends it back, so without this their homepage never loads.
 *
 * It lives for one fetch: every page starts with no cookies, and nothing is stored or carried to the next request.
 * A cookie only goes back to the exact host that set it, and a Secure one only over https.
 */
export class RedirectCookies {
  private readonly hosts = new Map<string, Map<string, StoredCookie>>();

  store(url: URL, setCookie: readonly string[] | undefined): void {
    for (const header of setCookie ?? []) {
      const [pair, ...attributes] = header.split(';');
      const equals = pair.indexOf('=');
      if (equals < 1) continue;
      const name = pair.slice(0, equals).trim();
      const value = pair.slice(equals + 1).trim();
      if (!NAME.test(name) || !VALUE.test(value)) continue;

      const attribute = new Map(
        attributes.map((a) => {
          const [key, ...rest] = a.split('=');
          return [key.trim().toLowerCase(), rest.join('=').trim()] as const;
        }),
      );
      const jar = this.hosts.get(url.host) ?? new Map<string, StoredCookie>();
      this.hosts.set(url.host, jar);
      if (isExpired(attribute)) jar.delete(name);
      else if (jar.has(name) || jar.size < MAX_COOKIES_PER_HOST) jar.set(name, { value, secure: attribute.has('secure') });
    }
  }

  headerFor(url: URL): string | undefined {
    const cookies = [...(this.hosts.get(url.host) ?? [])].filter(([, cookie]) => !cookie.secure || url.protocol === 'https:');
    const header = cookies.map(([name, cookie]) => `${name}=${cookie.value}`).join('; ');
    return header && header.length <= MAX_HEADER_CHARS ? header : undefined;
  }
}

// How a site deletes a cookie: no lifetime left, or an expiry date in the past. Max-Age wins over Expires.
function isExpired(attribute: ReadonlyMap<string, string>): boolean {
  const maxAge = attribute.get('max-age');
  if (maxAge !== undefined && /^-?\d+$/.test(maxAge)) return Number(maxAge) <= 0;
  const expires = Date.parse(attribute.get('expires') ?? '');
  return !Number.isNaN(expires) && expires <= Date.now();
}
