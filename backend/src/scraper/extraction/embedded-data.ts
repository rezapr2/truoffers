import type { CheerioAPI } from 'cheerio';

/**
 * Public data that ordering platforms embed in their pages for their own JavaScript to render. Reading it is
 * reading the page: nothing here makes a request, and the platforms' APIs are never called (spec §2.2).
 */

// Size limits for what is decoded and scanned, well within the 2 MB page cap.
const MAX_EMBEDDED_CHARS = 2 * 1024 * 1024;
const MAX_MATCHES = 50;

/** Foodhub: base64-encoded JSON in `<input id="prerender-data">`, holding the store's settings and discounts. */
export function foodhubPrerender($: CheerioAPI): { store: Record<string, unknown> } | null {
  const raw = $('input#prerender-data').attr('value');
  if (!raw || raw.length > MAX_EMBEDDED_CHARS) return null;
  try {
    const outer = JSON.parse(Buffer.from(raw, 'base64').toString('utf8')) as Record<string, unknown>;
    const store = typeof outer.store === 'string' ? JSON.parse(outer.store) : outer.store;
    return store && typeof store === 'object' ? { store: store as Record<string, unknown> } : null;
  } catch {
    return null;
  }
}

/** Next.js App Router: the page's data streamed as `self.__next_f.push([1, "<chunk>"])` script calls. */
export function nextFlightText($: CheerioAPI): string {
  let text = '';
  $('script:not([src])').each((_, el) => {
    if (text.length > MAX_EMBEDDED_CHARS) return false;
    const source = $(el).html() ?? '';
    if (!source.includes('__next_f')) return undefined;
    for (const match of source.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)) {
      try {
        text += JSON.parse(match[1]) as string;
      } catch {
        // A chunk that isn't a plain string literal carries no page data we read.
      }
    }
    return undefined;
  });
  return text.slice(0, MAX_EMBEDDED_CHARS);
}

// The JSON array or object that starts at `start`, found by bracket matching that respects strings.
export function jsonValueAt(text: string, start: number): unknown {
  const open = text[start];
  if (open !== '[' && open !== '{') return undefined;
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '[' || ch === '{') depth++;
    else if (ch === ']' || ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(start, i + 1));
        } catch {
          return undefined;
        }
      }
    }
  }
  return undefined;
}

/** Every JSON array or object stored under `"key":` in a blob of streamed data. */
export function jsonValuesForKey(text: string, key: string): unknown[] {
  const needle = `"${key}":`;
  const values: unknown[] = [];
  for (let index = text.indexOf(needle); index >= 0 && values.length < MAX_MATCHES; index = text.indexOf(needle, index + needle.length)) {
    const value = jsonValueAt(text, index + needle.length);
    if (value !== undefined) values.push(value);
  }
  return values;
}

/** Every JSON object that begins with `{"<firstKey>":` in a blob of streamed data. */
export function jsonObjectsStartingWith(text: string, firstKey: string): Record<string, unknown>[] {
  const needle = `{"${firstKey}":`;
  const objects: Record<string, unknown>[] = [];
  for (let index = text.indexOf(needle); index >= 0 && objects.length < MAX_MATCHES * 4; index = text.indexOf(needle, index + needle.length)) {
    const value = jsonValueAt(text, index);
    if (value && typeof value === 'object' && !Array.isArray(value)) objects.push(value as Record<string, unknown>);
  }
  return objects;
}

const ROUTER_DATA = /\$_TSR\.router\s*=\s*\(\s*\$R\s*=>\s*(?=\$R\[)/;

/**
 * TanStack Start: the page's data, left for the site's own JavaScript in a script that starts
 * `$_TSR.router=($R=>$R[0]={...`. Undefined when the page has none.
 */
export function tanstackRouterData($: CheerioAPI): unknown {
  for (const el of $('script:not([src])').toArray()) {
    const source = $(el).html() ?? '';
    if (source.length > MAX_EMBEDDED_CHARS) continue;
    const start = ROUTER_DATA.exec(source);
    if (start) return javascriptLiteralAt(source, start.index + start[0].length);
  }
  return undefined;
}

const MAX_LITERAL_DEPTH = 200;

class NotPlainData extends Error {}

/**
 * A value written as a JavaScript literal, read as data and never run. A value used more than once is numbered where
 * it first appears (`$R[30]={...}`) and is that number alone from then on (`$R[30]`). Reading stops at the first thing
 * that isn't plain data, such as a function, and keeps what came before it.
 */
export function javascriptLiteralAt(text: string, start = 0): unknown {
  const numbered = new Map<string, unknown>();
  let at = start;
  const token = (pattern: RegExp): RegExpExecArray | null => {
    pattern.lastIndex = at;
    const match = pattern.exec(text);
    if (match) at += match[0].length;
    return match;
  };
  const expect = (char: string) => {
    if (text[at] !== char) throw new NotPlainData();
    at++;
  };
  const string = (): string | undefined => {
    const raw = token(/"[^"\\]*(?:\\[\s\S][^"\\]*)*"/y)?.[0];
    if (raw === undefined) return undefined;
    try {
      // JSON's string syntax, plus the \x3C that keeps "</script>" out of a script.
      return JSON.parse(raw.replace(/\\(?:x([0-9a-f]{2})|[\s\S])/gi, (escape: string, hex?: string) => (hex ? `\\u00${hex}` : escape))) as string;
    } catch {
      throw new NotPlainData();
    }
  };
  const primitive = (): unknown => {
    const text = string();
    if (text !== undefined) return text;
    const constant = token(/!0|!1|null|void 0/y)?.[0];
    if (constant) return constant === '!0' ? true : constant === '!1' ? false : constant === 'null' ? null : undefined;
    const number = token(/-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/iy)?.[0];
    if (number) return Number(number);
    const date = token(/new Date\("([^"\\]*)"\)/y);
    if (date) return date[1];
    throw new NotPlainData();
  };
  // Each object and list is stored before it is filled, so that what was read survives a stop part-way through it.
  const read = (store: (value: unknown) => void, depth: number): void => {
    if (depth > MAX_LITERAL_DEPTH) throw new NotPlainData();
    const number = token(/\$R\[(\d+)\]/y)?.[1];
    if (number !== undefined) {
      if (text[at] !== '=') return store(numbered.get(number));
      at++;
      return read((value) => {
        numbered.set(number, value);
        store(value);
      }, depth + 1);
    }
    if (text[at] === '{') {
      at++;
      const object: Record<string, unknown> = {};
      store(object);
      while (text[at] !== '}') {
        const key = token(/[a-z_$][\w$]*|\d+/iy)?.[0] ?? string();
        if (key === undefined) throw new NotPlainData();
        expect(':');
        read((value) => {
          if (key !== '__proto__') object[key] = value;
        }, depth + 1);
        if (text[at] !== '}') expect(',');
      }
      return expect('}');
    }
    if (text[at] === '[') {
      at++;
      const list: unknown[] = [];
      store(list);
      while (text[at] !== ']') {
        const index = list.length;
        read((value) => (list[index] = value), depth + 1);
        if (text[at] !== ']') expect(',');
      }
      return expect(']');
    }
    return store(primitive());
  };

  let result: unknown;
  try {
    read((value) => (result = value), 0);
  } catch (error) {
    if (!(error instanceof NotPlainData)) throw error;
  }
  return result;
}

// Short, verbatim JSON for evidence: only the named keys of an embedded record.
export function jsonSnippet(record: Record<string, unknown>, keys: string[]): string {
  return JSON.stringify(Object.fromEntries(keys.filter((k) => record[k] !== undefined && record[k] !== null).map((k) => [k, record[k]])));
}

// A path-style S3 URL names its bucket in the path: s3.eu-west-1.amazonaws.com/images.feedmeonline.co.uk/logo.png.
const S3_PATH_STYLE_HOST = /^s3(?:[.-][a-z0-9-]+)*\.amazonaws\.com$/;
const DOMAIN_LIKE_BUCKET = /^\/((?:[a-z0-9-]+\.)+[a-z]{2,})\//;

/** The domain a path-style S3 URL's bucket is named after, if it is. */
export function bucketDomainOf(url: URL): string | undefined {
  return S3_PATH_STYLE_HOST.test(url.hostname.toLowerCase()) ? DOMAIN_LIKE_BUCKET.exec(url.pathname.toLowerCase())?.[1] : undefined;
}

/**
 * Every host a page references: asset tags, images in inline styles, and absolute URLs inside structured data and
 * inline scripts. A bucket named after a domain and read path-style counts as that domain, since platforms serve
 * their assets that way too.
 */
export function referencedHosts($: CheerioAPI, limit = 500): string[] {
  const hosts = new Set<string>();
  const add = (raw: string | undefined) => {
    if (!raw || hosts.size >= limit || !/^(https?:)?\/\//i.test(raw)) return;
    try {
      const url = new URL(raw, 'https://placeholder.invalid');
      hosts.add(url.hostname.toLowerCase());
      const bucket = bucketDomainOf(url);
      if (bucket && hosts.size < limit) hosts.add(bucket);
    } catch {
      // ignore malformed URLs
    }
  };
  $('script[src], link[href], img[src], source[src]').each((_, el) => add($(el).attr('src') ?? $(el).attr('href')));
  $('[style*="url("]').each((_, el) => {
    for (const match of ($(el).attr('style') ?? '').matchAll(/url\(\s*["']?([^"')\s]+)/gi)) add(match[1]);
  });
  $('script:not([src])').each((_, el) => {
    const source = ($(el).html() ?? '').slice(0, MAX_EMBEDDED_CHARS);
    for (const match of source.matchAll(/https?:(?:\\?\/){2}([a-z0-9.-]+\.[a-z]{2,})/gi)) {
      if (hosts.size >= limit) break;
      hosts.add(match[1].toLowerCase());
    }
  });
  return [...hosts];
}
