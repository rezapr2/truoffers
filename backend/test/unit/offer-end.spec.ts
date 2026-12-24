import { flashDealsFrom, isCountingDown, lastUsable } from '../../src/common/offer-end';
import type { Weekday } from '../../src/common/scraper.enums';
import { londonEndOfDay } from '../../src/scraper/extraction/london-time';

describe('lastUsable', () => {
  // Friday
  const friday = londonEndOfDay('2026-07-10');

  it('is the end date for an offer that runs all day, every day', () => {
    expect(lastUsable({ endsAt: friday })).toEqual(friday);
    expect(lastUsable({ endsAt: new Date('2026-07-10T17:00:00Z') })).toEqual(new Date('2026-07-10T17:00:00Z'));
    expect(lastUsable({})).toBeNull();
  });

  it('is when the last time window closes, in UK time summer and winter', () => {
    expect(lastUsable({ endsAt: friday, dailyStartTime: '17:00', dailyEndTime: '21:00' })).toEqual(new Date('2026-07-10T20:00:00Z'));
    expect(lastUsable({ endsAt: londonEndOfDay('2026-12-11'), dailyStartTime: '17:00', dailyEndTime: '21:00' })).toEqual(new Date('2026-12-11T21:00:00Z'));
  });

  it('goes back to the last day the offer runs on', () => {
    const days: Weekday[] = ['mon', 'tue', 'wed'];
    expect(lastUsable({ endsAt: friday, eligibleWeekdays: days })).toEqual(londonEndOfDay('2026-07-08'));
    expect(lastUsable({ endsAt: friday, eligibleWeekdays: days, dailyStartTime: '12:00', dailyEndTime: '14:30' })).toEqual(new Date('2026-07-08T13:30:00Z'));
  });

  it('uses the day before when the offer ends before its window opens', () => {
    // Ends Friday at noon, but only runs 17:00–21:00: Thursday evening is the last chance
    expect(lastUsable({ endsAt: new Date('2026-07-10T11:00:00Z'), dailyStartTime: '17:00', dailyEndTime: '21:00' })).toEqual(new Date('2026-07-09T20:00:00Z'));
  });
});

describe('isCountingDown', () => {
  const now = new Date('2026-07-10T12:00:00Z');
  const inHours = (h: number) => new Date(now.getTime() + h * 3600_000);

  it('is true only in the last 24 hours of an offer that has started', () => {
    expect(isCountingDown({ endsAt: inHours(24) }, now)).toBe(true);
    expect(isCountingDown({ endsAt: inHours(24.1) }, now)).toBe(false);
    expect(isCountingDown({ endsAt: inHours(-1) }, now)).toBe(false);
    expect(isCountingDown({ endsAt: inHours(5), startsAt: inHours(1) }, now)).toBe(false);
    expect(isCountingDown({}, now)).toBe(false);
  });
});

describe('flashDealsFrom', () => {
  const now = new Date('2026-07-10T12:00:00Z');
  const inHours = (h: number) => new Date(now.getTime() + h * 3600_000);
  const offer = (_id: string, hours?: number, extra = {}) => ({ _id, endsAt: hours === undefined ? undefined : inHours(hours), promoted: false, ...extra });

  it('puts paid deals first in booking order, then offers about to end, soonest first', () => {
    const offers = [offer('later', 20), offer('ongoing'), offer('paid-2', 30), offer('soon', 2), offer('next-week', 170), offer('paid-1', 40)];
    expect(flashDealsFrom(offers, ['paid-1', 'elsewhere', 'paid-2'], now).map((o) => [o._id, o.promoted])).toEqual([
      ['paid-1', true],
      ['paid-2', true],
      ['soon', false],
      ['later', false],
    ]);
  });

  it('labels only the paid ones, and leaves out deals that are over or all claimed', () => {
    const offers = [offer('top-of-search', 3, { promoted: true }), offer('claimed', 3, { maxRedemptions: 50, redemptionCount: 50 }), offer('over', -1), offer('paid-over', -1)];
    expect(flashDealsFrom(offers, ['paid-over'], now).map((o) => [o._id, o.promoted])).toEqual([['top-of-search', false]]);
  });

  it('shows six at most, so the paid ones are never the ones cut', () => {
    const offers = Array.from({ length: 9 }, (_, i) => offer(`o${i}`, i + 1));
    expect(flashDealsFrom(offers, ['o8'], now).map((o) => o._id)).toEqual(['o8', 'o0', 'o1', 'o2', 'o3', 'o4']);
  });
});
