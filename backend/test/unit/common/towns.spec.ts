import { isTownNear, requireTown } from '../../../src/common/towns';

const SMETHWICK = { lat: 52.4762, lng: -1.9673 };
const place = (name_1: string, latitude: number, longitude: number, name_2: string | null = null) => ({ name_1, name_2, latitude, longitude });
// As postcodes.io has them
const PLACES = [
  place('Smethwick', 52.4907, -1.9678),
  place('West Smethwick', 52.4997, -1.9901),
  place('Digbeth', 52.475, -1.8864),
  place("King's Norton", 52.4076, -1.9288),
  place('Whitby', 54.4851, -0.6171),
  place('Chester Road', 52.5353, -1.8329),
  place('Royal Leamington Spa', 52.2852, -1.5201),
  place('Burton upon Trent', 52.8019, -1.6367),
  place('Kingston upon Hull', 53.7443, -0.3325),
  place('Newcastle upon Tyne', 54.9738, -1.6132),
  place('Chester-le-Street', 54.8585, -1.5741),
  place('Swansea', 51.6195, -3.9459, 'Abertawe'),
];

describe('whether a town is one', () => {
  let answer: (q: string) => Response | Promise<Response>;
  const words = (s: string) => s.toLowerCase().replace(/'/g, '').split(/[\s-]+/);
  beforeEach(() => {
    answer = (q) => Response.json({ result: PLACES.filter((p) => [p.name_1, p.name_2 ?? ''].some((n) => words(q).every((w) => words(n).includes(w)))) });
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => answer(new URL(String(input)).searchParams.get('q')!));
  });
  afterEach(() => jest.restoreAllMocks());

  it('is for towns and areas near the postcode, however they are written', async () => {
    for (const town of ['Smethwick', ' smethwick ', 'Digbeth', 'Kings Norton', 'Birmingham']) expect([town, await isTownNear(town, 'B66 4BL', SMETHWICK)]).toEqual([town, true]);
    const elsewhere: [string, string, number, number][] = [
      ['Leamington Spa', 'CV32 4AA', 52.29, -1.53],
      ['Burton on Trent', 'DE14 1AA', 52.8, -1.63],
      ['Burton-on-Trent', 'DE14 1AA', 52.8, -1.63],
      ['Hull', 'HU1 1AA', 53.74, -0.33],
      ['Newcastle', 'NE1 1AA', 54.97, -1.61],
      ['Chester-le-Street', 'DH3 3AA', 54.86, -1.57],
      ['Abertawe', 'SA1 1AA', 51.62, -3.94],
    ];
    for (const [town, postcode, lat, lng] of elsewhere) expect([town, await isTownNear(town, postcode, { lat, lng })]).toEqual([town, true]);
  });

  it('is not for a street, a county, a town cut off wrongly or one far away', async () => {
    for (const town of ['Smethwick S', 'Darthmouth Middleway', 'Dartmouth Middleway', 'Chester Road', '609 Bearwood', 'West Midlands', 'Whitby', 'Smethwick, Birmingham']) {
      expect([town, await isTownNear(town, 'B66 4BL', SMETHWICK)]).toEqual([town, false]);
    }
  });

  it('is given the benefit of the doubt when it can’t be looked up, but a street isn’t', async () => {
    for (const down of [() => Promise.reject(new Error('down')), () => new Response('', { status: 503 })]) {
      answer = down;
      expect(await isTownNear('Bearwood', 'B66 4BL', SMETHWICK)).toBe(true);
      expect(await isTownNear('Dartmouth Middleway', 'B7 4AT', SMETHWICK)).toBe(false);
    }
    // More places of that name than it gives at once
    answer = () => Response.json({ result: Array(100).fill(place('Newton', 58, -3)) });
    expect(await isTownNear('Newton', 'B66 4BL', SMETHWICK)).toBe(true);
    // Northern Ireland isn't covered
    answer = () => Response.json({ result: [] });
    expect(await isTownNear('Lisburn', 'BT28 1AA', SMETHWICK)).toBe(true);
  });

  it('is asked for in words the person can act on', async () => {
    await expect(requireTown('Smethwick S', 'b66 4bl', SMETHWICK)).rejects.toThrow('We can’t find a town called “Smethwick S” near B66 4BL. Check the spelling, or enter Birmingham. A street goes in the address.');
    for (const none of [undefined, '', '  ']) await expect(requireTown(none, 'B66 4BL', SMETHWICK)).resolves.toBeUndefined();
  });
});
