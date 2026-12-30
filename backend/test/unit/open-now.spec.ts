import path from 'node:path';
import { isBankHoliday } from '../../src/opening-hours/bank-holidays';
import { isOpenNow, OpeningTimes } from '../../src/opening-hours/open-now';
import { DAYS } from '../../src/opening-hours/opening-hours';

// The site's own rule, by path rather than an import: the two are built separately, and tsc must not pull it in here
const site = (file: string) => jest.requireActual(path.join(__dirname, '../../../frontend/lib', file));

const everyDay = (hours: string) => Object.fromEntries(DAYS.map((d) => [d, hours]));
const open = (now: string, fields: OpeningTimes = {}) => isOpenNow({ openingHours: everyDay('12:00–23:00'), postcode: 'B45 9QD', ...fields }, new Date(now));

describe('whether a takeaway is open now', () => {
  it('goes by the usual hours, and never guesses', () => {
    expect(open('2026-12-24T18:00:00Z')).toBe(true);
    expect(open('2026-12-24T11:59:00Z')).toBe(false);
    expect(open('2026-12-24T23:00:00Z')).toBe(false);
    expect(open('2026-12-24T18:00:00Z', { openingHours: undefined })).toBe(false);
    expect(open('2026-12-24T18:00:00Z', { openingHours: everyDay('Closed') })).toBe(false);
    expect(open('2026-12-24T03:00:00Z', { openingHours: everyDay('Open 24 hours') })).toBe(true);
  });

  it('counts the hours after midnight to the day before, in UK time', () => {
    const late = { openingHours: { ...everyDay('Closed'), friday: '17:00–02:00' } };
    // Friday 17 July is on British Summer Time: 00:30 UTC on Saturday is 01:30 there
    expect(open('2026-07-18T00:30:00Z', late)).toBe(true);
    expect(open('2026-07-18T01:00:00Z', late)).toBe(false);
    expect(open('2026-07-17T00:30:00Z', late)).toBe(false);
  });

  it('is open on a bank holiday only when the takeaway has hours for it', () => {
    expect(open('2027-01-01T18:00:00Z')).toBe(false);
    expect(open('2027-01-01T18:00:00Z', { holidayHours: [{ date: '2027-01-01', hours: '17:00–21:00' }] })).toBe(true);
    // 2 January is one in Scotland; a district is enough to tell
    expect(open('2027-01-02T18:00:00Z')).toBe(true);
    expect(open('2027-01-02T18:00:00Z', { postcode: undefined, postcodeArea: 'G1' })).toBe(false);
  });

  it('agrees with the "Open now" label on the site’s cards', () => {
    const { openStatus } = site('offer-display.ts');
    const hours = ['17:00–23:00', '12:00–14:00, 17:00–23:30', '05:00–08:00, 15:00–04:59', '12:00-00:00', '9.30 - 21.00', 'Open 24 hours', 'Closed', 'From five', undefined];
    const wrong: string[] = [];
    // Every 97 minutes from before Christmas to after New Year, and over the change to summer time
    for (const from of ['2026-12-24T00:00:00Z', '2027-03-26T00:00:00Z'])
      for (let at = Date.parse(from); at < Date.parse(from) + 11 * 86_400_000; at += 97 * 60_000)
        for (const [i, text] of hours.entries()) {
          const listing = {
            openingHours: { ...everyDay('11:00–01:00'), friday: text, saturday: text, monday: hours[(i + 3) % hours.length] } as never,
            holidayHours: i % 2 ? [{ date: '2027-01-01', hours: '12:00–02:00' }] : undefined,
            postcodeArea: ['B1', 'EH1', 'BT1'][i % 3],
          };
          const now = new Date(at);
          if (isOpenNow(listing, now) !== !!openStatus(listing, now)?.open) wrong.push(`${now.toISOString()} ${text}`);
        }
    expect(wrong).toEqual([]);
  });

  it('has the same bank holidays as the site', () => {
    const { bankHoliday } = site('bank-holidays.ts');
    const wrong: string[] = [];
    for (let at = Date.UTC(2026, 0, 1); at < Date.UTC(2037, 0, 1); at += 86_400_000) {
      const date = new Date(at).toISOString().slice(0, 10);
      for (const postcode of ['B1 1AA', 'EH1', 'BT1 1AA', undefined]) if (isBankHoliday(date, postcode) !== !!bankHoliday(date, postcode)) wrong.push(`${date} ${postcode}`);
    }
    expect(wrong).toEqual([]);
  });
});
