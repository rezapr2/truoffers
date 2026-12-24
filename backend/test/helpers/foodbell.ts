import { createServer, IncomingMessage, Server as HttpServer, ServerResponse } from 'node:http';
import { normaliseUkPhone } from '../../src/common/business-identity';
import { verifyRequest } from '../../src/foodbell/foodbell.signature';

export interface FakeStore {
  id: string;
  name: string;
  postcode: string;
  phone: string | null;
  domain: string;
  verified: boolean;
  verificationPhone: string | null;
  ownerName?: string;
  ownerEmail?: string;
  deals: unknown[];
}

export const SECRET = 'foodbell-test-shared-secret';
export const STORE_ID = '6ac000000000000000000f01';
export const CODE = 'K7QM-29XH';

/** A stand-in for Foodbell's partner API that insists on valid signatures. */
export function fakeFoodbell() {
  const state = {
    snapshot: null as unknown as Record<string, unknown>,
    seen: [] as { method: string; path: string; signatureOk: boolean }[],
    connectedBusiness: null as string | null,
    // What the lookup knows, and what each of those stores answers once connected
    stores: [] as FakeStore[],
    connects: [] as { storeId: string; body: Record<string, unknown> }[],
    // Only requests whose path contains this fail, when set
    failPath: null as string | null,
    // Answers every request with this instead, when set
    refuse: null as { status: number; body: string } | null,
  };
  const server: HttpServer = createServer((req: IncomingMessage, res: ServerResponse) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const ok = verifyRequest(SECRET, req.headers['x-truoffers-signature'] as string, req.method!, req.url!, body) === null;
      state.seen.push({ method: req.method!, path: req.url!, signatureOk: ok });
      const send = (status: number, payload: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(payload));
      };
      if (state.refuse) {
        res.writeHead(state.refuse.status);
        return res.end(state.refuse.body);
      }
      if (state.failPath && req.url!.includes(state.failPath)) return send(500, { message: 'internal words' });
      if (!ok) return send(401, { code: 'UNAUTHORIZED', message: 'Invalid or missing signature' });
      if (req.method === 'POST' && req.url === '/api/partners/truoffers/connect') {
        const { code, businessId } = JSON.parse(body);
        if (code !== CODE) return send(404, { code: 'CODE_NOT_FOUND', message: 'That code is not valid or has expired' });
        state.connectedBusiness = businessId;
        return send(200, state.snapshot);
      }
      if (req.method === 'GET' && req.url?.startsWith(`/api/partners/truoffers/stores/${STORE_ID}/snapshot`)) {
        if (!state.connectedBusiness) return send(404, { code: 'NOT_CONNECTED', message: 'not connected' });
        return send(200, state.snapshot);
      }
      if (req.method === 'POST' && req.url === `/api/partners/truoffers/stores/${STORE_ID}/disconnect`) {
        state.connectedBusiness = null;
        return send(200, { disconnected: true });
      }
      if (req.method === 'POST' && req.url === '/api/partners/truoffers/lookup') {
        const q = JSON.parse(body) as { phone?: string; domain?: string; postcode?: string };
        const fits = (s: FakeStore) => (q.phone && normaliseUkPhone(s.phone) === q.phone) || (q.domain && s.domain === q.domain) || (q.postcode && s.postcode === q.postcode);
        return send(200, { stores: state.stores.filter(fits).map(({ deals: _deals, ...s }) => s) });
      }
      const byId = /^\/api\/partners\/truoffers\/stores\/([^/?]+)\/(connect|snapshot)/.exec(req.url!);
      const store = state.stores.find((s) => s.id === byId?.[1]);
      if (byId && store) {
        const { deals, ...profile } = store;
        if (byId[2] === 'connect') {
          const sent = JSON.parse(body) as Record<string, unknown>;
          if (sent.verifiedPhone !== normaliseUkPhone(store.verificationPhone)) return send(403, { code: 'PHONE_MISMATCH', message: 'not the number on file' });
          state.connects.push({ storeId: store.id, body: sent });
        }
        return send(200, snapshot(deals, { ...profile, orderUrl: `https://${store.domain}` }));
      }
      send(404, { code: 'NOT_FOUND', message: 'no route' });
    });
  });
  return { server, state };
}

export const deal = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: '20% off orders over £15',
  description: null,
  kind: 'percent',
  value: 20,
  label: '20% off',
  appliesTo: 'order',
  minOrder: 15,
  code: null,
  delivery: true,
  collection: true,
  days: null,
  timeFrom: null,
  timeTo: null,
  startsAt: null,
  endsAt: null,
  newCustomersOnly: false,
  needsAccount: false,
  terms: 'Minimum order £15.',
  ...extra,
});

export const snapshot = (deals: unknown[], store: Record<string, unknown> = {}) => ({
  generatedAt: new Date().toISOString(),
  store: {
    id: STORE_ID,
    name: 'Bella Napoli',
    description: 'Wood-fired pizza since 1998.',
    address: '12 Otley Road',
    town: 'Leeds',
    postcode: 'LS6 3HN',
    phone: '0113 496 0101',
    email: 'hello@bellanapoli.test',
    orderUrl: 'https://bellanapoli.foodbell.co.uk',
    domain: 'bellanapoli.foodbell.co.uk',
    logo: 'https://cdn.foodbell.test/logo.png',
    delivery: true,
    collection: false,
    openingHours: { mon: '11:00-22:00', tue: 'closed' },
    socialLinks: { facebook: null, instagram: 'https://instagram.com/bellanapoli', x: null },
    ...store,
  },
  menu: {
    categories: [{ id: 'c1', name: 'Pizzas', description: null }],
    items: [
      { id: 'p1', name: 'Margherita', description: 'Tomato and mozzarella', category: 'Pizzas', price: 8, sizes: [{ label: '10"', price: 8 }, { label: '12"', price: 10.5 }], mealDeal: false, image: null, sortOrder: 0 },
      { id: 'p2', name: 'Garlic bread', description: null, category: 'Sides', price: 3.5, sizes: [], mealDeal: false, image: null, sortOrder: 1 },
    ],
  },
  deals,
  skipped: [{ id: 'g1', title: 'Spin-the-wheel prize', reason: 'personal' }],
});
