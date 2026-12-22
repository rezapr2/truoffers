import { Role } from '../../src/common/enums';
import { dropCollectedHours, HOURS_STALE_AFTER_MS, storeCollectedHours } from '../../src/opening-hours/collected-hours';
import { DAYS } from '../../src/opening-hours/opening-hours';
import { ReviewsService } from '../../src/reviews/reviews.module';
import { testModels, TestModels } from '../helpers/models';
import { connectTestMongo, disconnectTestMongo, resetTestMongo } from '../helpers/mongo';

const FOUND = { monday: 'Closed', tuesday: '17:00–23:00' };
const THEIRS = { monday: '12:00–22:00' };
const longAgo = new Date(Date.now() - HOURS_STALE_AFTER_MS - 60_000);

describe('collected opening hours', () => {
  let models: TestModels;
  let businesses: any;

  const listing = (fields: Record<string, unknown> = {}) =>
    businesses.create({ name: 'Golden Dragon', slug: `golden-dragon-${Math.random()}`, postcode: 'S1 4PP', ...fields });
  const stored = (b: { _id: unknown }) => businesses.findById(b._id).lean();

  beforeAll(async () => {
    await connectTestMongo();
    models = testModels();
    businesses = models.businesses;
  });
  beforeEach(resetTestMongo);
  afterAll(disconnectTestMongo);

  it.each([
    ['no hours', {}, true, true],
    ['an empty week', { openingHours: { monday: '' } }, true, true],
    ['hours from before sources were kept', { openingHours: THEIRS }, false, false],
    ['hours someone typed', { openingHours: THEIRS, openingHoursSource: 'manual' }, false, false],
    ['a connected Foodbell site', { openingHours: THEIRS, openingHoursSource: 'foodbell', foodbell: { storeId: 'x', status: 'connected' } }, false, false],
    ['a disconnected Foodbell site', { openingHours: THEIRS, openingHoursSource: 'foodbell', foodbell: { storeId: 'x', status: 'disconnected' } }, true, true],
    ['Google', { openingHours: THEIRS, openingHoursSource: 'google', openingHoursCheckedAt: new Date() }, true, true],
    ['its website', { openingHours: THEIRS, openingHoursSource: 'website', openingHoursCheckedAt: new Date() }, true, false],
    ['its website, long ago', { openingHours: THEIRS, openingHoursSource: 'website', openingHoursCheckedAt: longAgo }, true, true],
  ])('a listing with %s', async (_, fields, website, google) => {
    for (const [from, replaced] of [['website', website], ['google', google]] as const) {
      const business = await listing(fields);
      expect(await storeCollectedHours(businesses, business._id, from, FOUND)).toBe(replaced);
      const after = await stored(business);
      if (replaced) expect(after).toMatchObject({ openingHours: FOUND, openingHoursSource: from, openingHoursCheckedAt: expect.any(Date), updatedAt: business.updatedAt });
      else expect(after.openingHours).toEqual(THEIRS);
      await resetTestMongo();
    }
  });

  it('are dropped only from where they were collected', async () => {
    const typed = await listing({ openingHours: THEIRS, openingHoursSource: 'manual' });
    const google = await listing({ openingHours: THEIRS, openingHoursSource: 'google' });
    expect(await dropCollectedHours(businesses, 'google', {})).toBe(1);
    expect((await stored(typed)).openingHours).toEqual(THEIRS);
    expect(await stored(google)).not.toHaveProperty('openingHours');
  });

  describe('from Google', () => {
    const realFetch = global.fetch;
    const key = process.env.GOOGLE_PLACES_API_KEY;
    let place: Record<string, unknown>;
    let asked: string[];

    beforeEach(() => {
      process.env.GOOGLE_PLACES_API_KEY = 'test';
      asked = [];
      place = {
        rating: 4.5,
        userRatingCount: 120,
        displayName: { text: 'Golden Dragon' },
        formattedAddress: '31 Matilda St, Sheffield S1 4PP, UK',
        businessStatus: 'OPERATIONAL',
        regularOpeningHours: { periods: [{ open: { day: 5, hour: 17, minute: 0 }, close: { day: 6, hour: 0, minute: 30 } }] },
      };
      global.fetch = (async (url: string) => {
        asked.push(String(url));
        return new Response(JSON.stringify(String(url).includes('searchText') ? { places: [{ id: 'abc' }] } : place));
      }) as never;
    });
    afterEach(() => {
      global.fetch = realFetch;
      if (key === undefined) delete process.env.GOOGLE_PLACES_API_KEY;
      else process.env.GOOGLE_PLACES_API_KEY = key;
    });
    const sync = (b: { _id: unknown }) => new ReviewsService(businesses).syncBusiness(String(b._id), { userId: '000000000000000000000000', role: Role.SUPER_ADMIN });

    it('come with the rating, in one request, and go when Google no longer has them', async () => {
      const business = await listing();
      await sync(business);
      const after = await stored(business);
      expect(after.reviews).toMatchObject({ rating: 4.5, count: 120 });
      expect(after).toMatchObject({ openingHoursSource: 'google', openingHours: { ...Object.fromEntries(DAYS.map((d) => [d, 'Closed'])), friday: '17:00–00:30' } });
      expect(asked).toHaveLength(2);
      expect(asked[1]).toContain('regularOpeningHours');

      delete place.regularOpeningHours;
      await sync(business);
      expect(await stored(business)).not.toHaveProperty('openingHours');
    });

    it('are not taken from the shop next door', async () => {
      place.displayName = { text: 'Bella Napoli' };
      const business = await listing();
      await sync(business);
      expect(await stored(business)).not.toHaveProperty('openingHours');
    });

    it('are not kept past 30 days, even with the key taken away', async () => {
      const old = await listing({ openingHours: FOUND, openingHoursSource: 'google', openingHoursCheckedAt: longAgo });
      delete process.env.GOOGLE_PLACES_API_KEY;
      await new ReviewsService(businesses).nightlySync();
      expect(await stored(old)).not.toHaveProperty('openingHours');
      expect(asked).toHaveLength(0);
    });

    describe('when Google refuses the key', () => {
      beforeEach(() => {
        global.fetch = (async (url: string) => {
          asked.push(String(url));
          const error = { code: 403, message: 'Permission denied on the service.', status: 'PERMISSION_DENIED', details: [{ reason: 'ACCESS_DENIED' }] };
          return new Response(JSON.stringify({ error }), { status: 403 });
        }) as never;
      });

      it('leave the listing unsynced, to be tried again, and say why', async () => {
        const business = await listing();
        await expect(sync(business)).rejects.toThrow(/403 PERMISSION_DENIED \(ACCESS_DENIED\): Permission denied/);
        const after = await stored(business);
        expect(after.reviews.lastSync).toBeUndefined();
        expect(after).not.toHaveProperty('googlePlaceId');
      });

      it('stop the nightly sync at the first refusal', async () => {
        await listing({ status: 'active' });
        await listing({ status: 'active' });
        const service = new ReviewsService(businesses);
        const warnings: string[] = [];
        jest.spyOn((service as any).logger, 'warn').mockImplementation((msg) => warnings.push(String(msg)));
        await service.nightlySync();
        expect(asked).toHaveLength(1);
        expect(warnings.join('\n')).toMatch(/ACCESS_DENIED[\s\S]*stopped/);
      });
    });

    describe('for a new listing', () => {
      const settled = async (b: { _id: unknown }) => {
        for (let i = 0; i < 100; i++) {
          const after = await stored(b);
          if (after.reviews?.lastSync) return after;
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        throw new Error('the background sync never finished');
      };

      it('come in the background', async () => {
        const business = await listing();
        expect(new ReviewsService(businesses).syncInBackground(business._id)).toBeUndefined();
        const after = await settled(business);
        expect(after).toMatchObject({ googlePlaceId: 'abc', reviews: { rating: 4.5, count: 120 } });
      });

      it('are not asked for without a key, and a failed request is only logged', async () => {
        const business = await listing();
        process.env.GOOGLE_PLACES_API_KEY = '';
        new ReviewsService(businesses).syncInBackground(business._id);
        expect(asked).toHaveLength(0);

        process.env.GOOGLE_PLACES_API_KEY = 'test';
        global.fetch = (async () => {
          throw new Error('network down');
        }) as never;
        const service = new ReviewsService(businesses);
        const warned = new Promise<string>((resolve) => jest.spyOn((service as any).logger, 'warn').mockImplementation((msg) => resolve(String(msg))));
        service.syncInBackground(business._id);
        expect(await warned).toContain('network down');
        expect((await stored(business)).reviews.rating).toBe(0);
      });
    });
  });
});
