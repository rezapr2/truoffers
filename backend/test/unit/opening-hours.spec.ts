import { load } from 'cheerio';
import { hoursFromGoogle, isSameTakeaway } from '../../src/opening-hours/google-hours';
import { DAYS, parseDay, sameWeek, tidyHolidays, tidyWeek, WeekHours } from '../../src/opening-hours/opening-hours';
import { hoursFromHtml, hoursFromSchema } from '../../src/scraper/extraction/opening-hours';

const everyDay = (value: string, over: WeekHours = {}) => ({ ...Object.fromEntries(DAYS.map((d) => [d, value])), ...over });

describe('reading one day', () => {
  it.each([
    ['17:00-23:00', '17:00–23:00'],
    ['17:00–23:00', '17:00–23:00'],
    ['5pm - 11pm', '17:00–23:00'],
    ['5-11pm', '17:00–23:00'],
    ['11-10pm', '11:00–22:00'],
    ['12-3pm', '12:00–15:00'],
    ['5pm-11', '17:00–23:00'],
    ['4.30 p.m. to 12 midnight', '16:30–00:00'],
    ['12 noon – midnight', '12:00–00:00'],
    ['5pm-1am', '17:00–01:00'],
    ['1700-2300', '17:00–23:00'],
    ['17:00hrs - 23:00hrs', '17:00–23:00'],
    ['17:00:00-23:00:00', '17:00–23:00'],
    ['12:00-14:00, 17:00-23:30', '12:00–14:00, 17:00–23:30'],
    ['5pm-11pm & 12pm-2pm', '12:00–14:00, 17:00–23:00'],
    ['00:00-24:00', 'Open 24 hours'],
    ['00:00-23:59', 'Open 24 hours'],
    ['open 24 hours', 'Open 24 hours'],
    ['CLOSED', 'Closed'],
  ])('%s is %s', (raw, expected) => {
    expect(parseDay(raw, 'clock')).toBe(expected);
    expect(parseDay(parseDay(raw, 'clock')!, 'clock')).toBe(expected);
  });

  it.each(['5pm - late', 'ask in store', '5-11', '25:00-26:00', '17:00', '12:00-15:00, 14:00-20:00', '10-11pm', '12-3am', 'Closed 5pm-6pm', ''])('"%s" is not guessed', (raw) =>
    expect(parseDay(raw, 'clock')).toBeNull(),
  );

  it('reads a plain 24-hour time when typed, but not a website\'s "5:00 - 11:00"', () => {
    expect(parseDay('9:00-11:00', 'clock')).toBe('09:00–11:00');
    expect(parseDay('5:00 - 11:00', 'prose')).toBeNull();
    expect(parseDay('17:00 - 11:00', 'prose')).toBeNull();
    expect(parseDay('16:00 - 1:00', 'prose')).toBe('16:00–01:00');
    expect(parseDay('11:00 - 22:00', 'prose')).toBe('11:00–22:00');
  });
});

describe('hours someone typed', () => {
  it('are tidied, and the unreadable days named', () => {
    expect(tidyWeek({ monday: ' 5pm-11pm ', tuesday: 'closed', wednesday: '', thursday: 'evenings', friday: 5, funday: '1-2' })).toEqual({
      hours: { monday: '17:00–23:00', tuesday: 'Closed', thursday: 'evenings' },
      invalid: ['thursday'],
    });
  });

  it('leave an older free-text day alone until it changes', () => {
    expect(tidyWeek({ monday: 'From five' }, { monday: 'From five' }).invalid).toEqual([]);
    expect(tidyWeek({ monday: 'From six' }, { monday: 'From five' }).invalid).toEqual(['monday']);
  });

  it('are the same whatever order they come in, and empty means none', () => {
    expect(sameWeek({ monday: 'Closed', sunday: 'Closed' }, { sunday: 'Closed', monday: 'Closed', tuesday: '' })).toBe(true);
    expect(sameWeek({}, undefined)).toBe(true);
    expect(sameWeek({ monday: 'Closed' }, {})).toBe(false);
  });
});

describe('holiday hours someone typed', () => {
  it('tidies them up, in date order, without the days that are over', () => {
    const typed = [
      { date: '2027-01-01', hours: '5pm-10pm' },
      { date: '2026-12-25', hours: ' closed ' },
      { date: '2026-12-24', hours: 'as usual' },
    ];
    expect(tidyHolidays(typed, '2026-12-25')).toEqual({
      hours: [
        { date: '2026-12-25', hours: 'Closed' },
        { date: '2027-01-01', hours: '17:00–22:00' },
      ],
      invalid: [],
    });
  });

  it('names the dates it cannot use', () => {
    expect(tidyHolidays([{ date: '2026-12-25', hours: '' }], '2026-12-25').invalid).toEqual(['2026-12-25']);
    expect(tidyHolidays([{ date: '2027-02-30', hours: 'Closed' }], '2026-12-25').invalid).toEqual(['2027-02-30']);
    const twice = [{ date: '2026-12-25', hours: 'Closed' }, { date: '2026-12-25', hours: '12:00–15:00' }];
    expect(tidyHolidays(twice, '2026-12-25').invalid).toEqual(['2026-12-25']);
  });
});

describe('hours on a website', () => {
  const read = (html: string) => hoursFromHtml(load(`<body>${html}</body>`))?.hours ?? null;

  it('reads a sentence', () => {
    expect(read('<p>Open Monday to Sunday 5pm - 11pm</p>')).toEqual(everyDay('17:00–23:00'));
    expect(read('<p>We’re open 7 days a week: 12 noon to 10pm</p>')).toEqual(everyDay('12:00–22:00'));
    expect(read('<p>Open 5pm - 11pm every day</p>')).toEqual(everyDay('17:00–23:00'));
  });

  it('reads a table, with closed days and two shifts', () => {
    const rows = [['Mon', 'Closed'], ['Tues', '12:00 - 14:00<br>17:00 - 22:30'], ['Wed', '17:00 - 22:30'], ['Thurs', '17:00 - 22:30'], ['Fri', '5pm - midnight'], ['Sat', '5pm - 12am'], ['Sun', '5pm - 10pm']];
    expect(read(`<h3>Opening Times</h3><table>${rows.map(([d, h]) => `<tr><td>${d}</td><td>${h}</td></tr>`).join('')}</table>`)).toEqual({
      monday: 'Closed', tuesday: '12:00–14:00, 17:00–22:30', wednesday: '17:00–22:30', thursday: '17:00–22:30', friday: '17:00–00:00', saturday: '17:00–00:00', sunday: '17:00–22:00',
    });
  });

  it('reads spans of days that wrap round the weekend, and words run together in the markup', () => {
    expect(read('<h4>Opening Hours</h4><div><span>Sunday - Thursday</span><span>4:30pm-11pm</span></div><div><span>Fri &amp; Sat</span><span>4:30pm-11:30pm</span></div>')).toEqual(
      everyDay('16:30–23:00', { friday: '16:30–23:30', saturday: '16:30–23:30' }),
    );
  });

  it('leaves a day it does not mention unknown', () => {
    expect(read('<p>Opening hours: Tuesday - Sunday 5pm-11pm</p>')).not.toHaveProperty('monday');
  });

  it('takes the same hours twice, but not two different ones', () => {
    const hours = (close: string) => `<h4>Opening hours</h4><p>Mon - Sun: 5pm - ${close}</p><p>Find us on the High Street in Leeds, near the station.</p>`;
    expect(read(hours('11pm') + hours('11pm'))).toEqual(everyDay('17:00–23:00'));
    expect(read(hours('11pm') + hours('10pm'))).toBeNull();
  });

  it.each([
    ['delivery hours', '<h4>Delivery hours</h4><p>Mon - Sun: 5pm - 10pm</p>'],
    ['delivery under an opening heading', '<h4>Opening hours</h4><p>Delivery</p><p>Mon - Sun: 5pm - 10pm</p>'],
    ['holiday hours', '<h4>Christmas opening hours</h4><p>Mon - Sun: 5pm - 10pm</p>'],
    ['an offer', '<p>20% off Monday to Sunday 5pm - 7pm</p>'],
    ['only a few days', '<p>Open Friday - Sunday 5pm - 11pm</p>'],
    ['am or pm missing', '<h4>Opening hours</h4><p>Mon - Sun 5 - 11</p>'],
    ['times before days', '<h4>Opening hours</h4><p>5pm-10pm Monday</p><p>4pm-11pm Tuesday to Sunday</p>'],
    ['days across the top', '<h4>Opening hours</h4><table><tr><th>Mon</th><th>Tue</th><th>Wed</th><th>Thu</th><th>Fri</th><th>Sat</th><th>Sun</th></tr><tr><td>5pm-9pm</td><td>5pm-9pm</td><td>5pm-11pm</td></tr></table>'],
    ['a contradiction', '<h4>Opening hours</h4><p>Mon - Sun 5pm - 11pm</p><p>Friday 5pm - 12am</p>'],
    ['always open', '<h4>Opening hours</h4><p>Mon - Sun 24 hours</p>'],
    ['nothing', '<p>Order online for collection.</p>'],
  ])('ignores %s', (_, html) => expect(read(html)).toBeNull());

  it('keeps the opening hours when delivery hours follow', () => {
    expect(read('<h4>Opening hours</h4><p>Mon - Sun 5pm - 11pm</p><h4>Delivery hours</h4><p>Mon - Sun 5pm - 10pm</p>')).toEqual(everyDay('17:00–23:00'));
  });

  it('stays quick on a long page', () => {
    const started = Date.now();
    read('<p>Open Monday, Tuesday and Wednesday, opening hours 12 - 12 - 12 - mon - tue </p>'.repeat(4_000));
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});

describe('hours in structured data', () => {
  const spec = (dayOfWeek: unknown, opens?: string, closes?: string, extra = {}) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek, opens, closes, ...extra });

  it('reads a specification: shifts, closed days, and no holiday hours', () => {
    expect(
      hoursFromSchema({
        openingHoursSpecification: [
          spec('https://schema.org/Monday', '00:00', '00:00'),
          spec(['Tuesday', 'Wednesday', 'Thursday', 'Friday'], '12:00', '14:00'),
          spec(['Tuesday', 'Wednesday', 'Thursday', 'Friday'], '17:00:00', '23:00:00'),
          spec(['Saturday', 'Sunday'], '17:00', '01:00'),
          spec('Sunday', '10:00', '12:00', { validFrom: '2026-12-25', validThrough: '2026-12-26' }),
        ],
      }),
    ).toEqual({
      monday: 'Closed', tuesday: '12:00–14:00, 17:00–23:00', wednesday: '12:00–14:00, 17:00–23:00', thursday: '12:00–14:00, 17:00–23:00', friday: '12:00–14:00, 17:00–23:00', saturday: '17:00–01:00', sunday: '17:00–01:00',
    });
  });

  it.each([[['Mo-Th 11:00-22:00', 'Fr,Sa 11:00-23:00', 'Su 12:00-21:00']], ['Mo-Th 11:00-22:00, Fr,Sa 11:00-23:00, Su 12:00-21:00']])('reads %j', (openingHours) =>
    expect(hoursFromSchema({ openingHours })).toEqual(everyDay('11:00–22:00', { friday: '11:00–23:00', saturday: '11:00–23:00', sunday: '12:00–21:00' })),
  );

  it('ignores defaults, fragments and nonsense', () => {
    expect(hoursFromSchema({ openingHoursSpecification: spec(DAYS.map((d) => d), '00:00', '23:59') })).toBeNull();
    expect(hoursFromSchema({ openingHours: 'Mo 09:00-17:00' })).toBeNull();
    expect(hoursFromSchema({ openingHours: 5, openingHoursSpecification: [null, 'x', {}] })).toBeNull();
    expect(hoursFromSchema({})).toBeNull();
  });
});

describe('hours from Google', () => {
  const at = (day: number, hour?: number, minute?: number) => ({ day, hour, minute });
  const place = (periods: object[], extra = {}) => ({ regularOpeningHours: { periods }, ...extra });

  it('reads the week, with closed days, two shifts and closing after midnight', () => {
    expect(
      hoursFromGoogle(place([
        { open: at(2, 12), close: at(2, 14, 30) },
        { open: at(2, 17), close: at(2, 23) },
        { open: at(6, 17), close: at(0, 1) },
        { open: at(0, 16), close: at(1) },
      ])),
    ).toEqual(everyDay('Closed', { tuesday: '12:00–14:30, 17:00–23:00', saturday: '17:00–01:00', sunday: '16:00–00:00' }));
  });

  it('reads always open, and nothing when closed for good or not listed', () => {
    expect(hoursFromGoogle(place([{ open: at(0, 0, 0) }]))).toEqual(everyDay('Open 24 hours'));
    expect(hoursFromGoogle(place([{ open: at(1, 9), close: at(1, 17) }], { businessStatus: 'CLOSED_PERMANENTLY' }))).toBeNull();
    expect(hoursFromGoogle({})).toBeNull();
    expect(hoursFromGoogle(place([{ open: at(5, 10), close: at(0, 2) }]))).toBeNull();
  });

  it('only trusts the same name at the same postcode', () => {
    const google = { displayName: { text: 'Golden Dragon Chinese' }, formattedAddress: '31 Matilda St, Sheffield S1 4PP, UK' };
    expect(isSameTakeaway(google, { name: 'Golden Dragon', postcode: 's14pp' })).toBe(true);
    expect(isSameTakeaway(google, { name: 'Golden Dragon', postcode: 'S1 4PQ' })).toBe(false);
    expect(isSameTakeaway(google, { name: 'Bella Napoli', postcode: 'S1 4PP' })).toBe(false);
    expect(isSameTakeaway({}, { name: 'Golden Dragon', postcode: 'S1 4PP' })).toBe(false);
  });
});
