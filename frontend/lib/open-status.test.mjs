import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import { bankHoliday, nextBankHolidays } from './bank-holidays.ts';

// offer-display imports its neighbours the way the bundler wants, without ".ts"
registerHooks({
  resolve: (specifier, context, next) => next(/^\.\/[\w-]+$/.test(specifier) ? `${specifier}.ts` : specifier, context),
});
const { holidayHoursFrom, openStatus } = await import('./offer-display.ts');

const everyDay = (hours) => Object.fromEntries(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((day) => [day, hours]));
const status = (now, fields = {}) => openStatus({ openingHours: everyDay('12:00–23:00'), postcode: 'B45 9QD', ...fields }, new Date(now))?.label ?? null;
const MAY_DIFFER = 'Hours may differ today';

describe('open now', () => {
  it('goes by the usual hours on a usual day', () => {
    assert.equal(status('2026-12-24T18:00:00Z'), 'Open now · closes 23:00');
    assert.equal(status('2026-12-24T10:00:00Z'), 'Closed · opens 12:00');
    assert.equal(status('2026-12-24T18:00:00Z', { openingHours: undefined }), null);
  });

  it('never says open on a bank holiday the takeaway has no hours for', () => {
    // Christmas Day, Boxing Day on a Saturday, and the Monday it is moved to
    for (const day of ['2026-12-25', '2026-12-26', '2026-12-28']) assert.equal(status(`${day}T18:00:00Z`), MAY_DIFFER);
    assert.equal(status('2026-12-25T09:00:00Z'), MAY_DIFFER);
    // A list's card has only the district
    assert.equal(status('2026-12-25T18:00:00Z', { postcode: undefined, postcodeArea: 'B45' }), MAY_DIFFER);
    // Hours that aren't known stay that
    assert.equal(status('2026-12-25T18:00:00Z', { openingHours: undefined }), null);
  });

  it('goes by the holiday hours when they are set', () => {
    const closed = { holidayHours: [{ date: '2026-12-25', hours: 'Closed' }] };
    const short = { holidayHours: [{ date: '2026-12-25', hours: '12:00–16:00' }] };
    assert.equal(status('2026-12-25T13:00:00Z', closed), 'Closed');
    assert.equal(status('2026-12-25T13:00:00Z', short), 'Open now · closes 16:00');
    assert.equal(status('2026-12-25T18:00:00Z', short), 'Closed');
    assert.equal(status('2026-12-25T13:00:00Z', { ...short, openingHours: undefined }), 'Open now · closes 16:00');
    // On any other day too
    assert.equal(status('2026-12-24T18:00:00Z', { holidayHours: [{ date: '2026-12-24', hours: 'Closed' }] }), 'Closed');
  });

  it('counts the hours after midnight to the day before', () => {
    const late = { openingHours: everyDay('17:00–02:00') };
    assert.equal(status('2026-12-25T00:30:00Z', late), 'Open now · closes 02:00');
    assert.equal(status('2026-12-29T00:30:00Z', late), MAY_DIFFER);
    assert.equal(status('2026-12-29T00:30:00Z', { ...late, holidayHours: [{ date: '2026-12-28', hours: 'Closed' }] }), 'Closed · opens 17:00');
  });

  it('goes by the UK date, in summer too', () => {
    // 23:30 UTC on Sunday 30 August is 00:30 on the bank holiday
    assert.equal(status('2026-08-30T23:30:00Z', { openingHours: everyDay('00:00–23:00') }), MAY_DIFFER);
  });

  it('lists the holiday hours that are not over', () => {
    const holidayHours = ['2026-12-25', '2026-12-29', '2027-01-01'].map((date) => ({ date, hours: 'Closed' }));
    assert.deepEqual(holidayHoursFrom({ holidayHours }, new Date('2026-12-29T22:00:00Z')).map((h) => h.date), ['2026-12-29', '2027-01-01']);
  });
});

describe('bank holidays', () => {
  const inYear = (year, postcode) => nextBankHolidays(`${year}-01-01`, postcode, 20).map((h) => h.date).filter((date) => date.startsWith(year));

  // From https://www.gov.uk/bank-holidays, with the weekend days themselves (26 December 2026, 25 and 26 December 2027)
  it('are the official ones in each nation', () => {
    assert.deepEqual(inYear('2026', 'B1 1AA'), ['2026-01-01', '2026-04-03', '2026-04-06', '2026-05-04', '2026-05-25', '2026-08-31', '2026-12-25', '2026-12-26', '2026-12-28']);
    assert.deepEqual(inYear('2027', 'B1 1AA'), ['2027-01-01', '2027-03-26', '2027-03-29', '2027-05-03', '2027-05-31', '2027-08-30', '2027-12-25', '2027-12-26', '2027-12-27', '2027-12-28']);
    assert.equal(bankHoliday('2027-01-04', 'EH1 1AA'), '2nd January (substitute day)');
    assert.equal(bankHoliday('2027-03-29', 'G1 1AA'), null);
    assert.equal(bankHoliday('2027-08-02', 'G1 1AA'), 'Summer bank holiday');
    assert.equal(bankHoliday('2027-03-17', 'BT1 1AA'), 'St Patrick’s Day');
    assert.equal(bankHoliday('2027-03-17', 'B1 1AA'), null);
  });
});
