import { FhrsEstablishment, FhrsService } from '../../src/hygiene/fhrs.service';
import { pickEstablishment, sameName, similarName, stillMatches } from '../../src/hygiene/hygiene-match';
import { HygieneService, hygieneScheme, inspectionDate } from '../../src/hygiene/hygiene.service';

const entry = (over: Partial<FhrsEstablishment>): FhrsEstablishment => ({
  fhrsId: '1',
  name: 'Golden Dragon',
  address: '31 Matilda Street, Sheffield',
  postcode: 'S1 4PP',
  rating: '5',
  ratingDate: '2025-03-04T00:00:00',
  ratingKey: 'fhrs_5_en-gb',
  ...over,
});

describe('matching a takeaway to the hygiene register', () => {
  const takeaway = { name: 'Golden Dragon', postcode: 's14pp', address: '31 Matilda Street' };

  it.each([
    ['Golden Dragon', 'THE GOLDEN DRAGON LTD'],
    ['Golden Dragon', 'ABC Foods Ltd T/A Golden Dragon'],
    ['Golden Dragon', 'Golden Dragon (Unit 4)'],
    ['Pizza Hut', 'Pizzahut'],
    ['Adams pizza and grill', 'Bun N Dough / Adams Pizza and Grill'],
    ['Golden Dragon', 'Wok Inn/Golden Dragon'],
  ])('%s is the same name as %s', (a, b) => expect(sameName(a, b)).toBe(true));

  it.each([
    ['Dominos', "Domino's Pizza", true],
    ['Golden Dragon', 'Golden Dragon Chinese', true],
    ['Dallas Pizza', 'Dallas Chicken & Pizza', true],
    ['Empire Pizza', 'Empire Pizza and Fried Chicken', true],
    ['Pizza Palace', 'Kebab Palace', false],
    ['Perfect Fried Chicken', 'Tennessee Fried Chicken', false],
    ['Kebab', 'Dallas Pizza/Kebab', false],
    ['Adams Pizza', 'Bun N Dough / Caspian Pizza', false],
    ['Pizza Kebab', 'Pizza Kebab House Grill', false],
    ['Dragon', 'Golden Dragon', false],
  ])('%s and %s similar: %s', (a, b, expected) => expect(similarName(a, b)).toBe(expected));

  it('needs the same postcode', () => {
    expect(pickEstablishment(takeaway, [entry({})])?.fhrsId).toBe('1');
    expect(pickEstablishment(takeaway, [entry({ postcode: 'S1 4PQ' })])).toBeNull();
    expect(pickEstablishment(takeaway, [entry({ postcode: undefined })])).toBeNull();
  });

  it('prefers the exact name, and tells two alike apart by street number or not at all', () => {
    const similar = entry({ fhrsId: '2', name: 'Golden Dragon Chinese' });
    expect(pickEstablishment(takeaway, [similar, entry({})])?.fhrsId).toBe('1');
    const other = entry({ fhrsId: '3', address: '99 Matilda Street' });
    expect(pickEstablishment(takeaway, [other, entry({})])?.fhrsId).toBe('1');
    expect(pickEstablishment({ ...takeaway, address: undefined }, [other, entry({})])).toBeNull();
    expect(pickEstablishment(takeaway, [{ ...similar, address: '99 Matilda Street' }])).toBeNull();
  });

  it('looks past the area at the end of a name, at the same street number only', () => {
    const harborne = { name: 'Caspian Pizza Harborne', postcode: 'B17 9PP', address: '180 High Street Harborne, Birmingham' };
    const caspian = entry({ name: 'Caspian Pizza and Grill', postcode: 'B17 9PP', address: '180 High Street, Harborne, Birmingham' });
    expect(pickEstablishment(harborne, [caspian])?.fhrsId).toBe('1');
    expect(pickEstablishment(harborne, [{ ...caspian, address: '182 High Street, Harborne, Birmingham' }])).toBeNull();
    expect(pickEstablishment({ ...harborne, address: 'High Street Harborne' }, [caspian])).toBeNull();
    expect(pickEstablishment(harborne, [{ ...caspian, name: 'Harborne Grill' }])).toBeNull();
  });

  it('drops a stored entry once the name or postcode is different', () => {
    expect(stillMatches(takeaway, entry({}))).toBe(true);
    expect(stillMatches({ ...takeaway, name: 'Bella Napoli' }, entry({}))).toBe(false);
    expect(stillMatches({ ...takeaway, postcode: 'S1 1AA' }, entry({}))).toBe(false);
  });

  it('reads the scheme and the date', () => {
    expect([hygieneScheme('fhrs_5_en-gb'), hygieneScheme('fhrs_5_cy-gb'), hygieneScheme('fhis_pass_en-gb')]).toEqual(['fhrs', 'fhrs_wales', 'fhis']);
    expect(inspectionDate('2025-07-01T00:00:00')?.toISOString()).toBe('2025-07-01T00:00:00.000Z');
    expect(inspectionDate('1901-01-01T00:00:00')).toBeUndefined();
    expect(inspectionDate(undefined)).toBeUndefined();
  });
});

describe('storing the rating', () => {
  const business = { _id: 'b1', name: 'Golden Dragon', postcode: 'S1 4PP', address: '31 Matilda Street' };
  const setup = (batch: unknown[] = []) => {
    const updateOne = jest.fn().mockResolvedValue({ matchedCount: 1 });
    const query = { select: () => query, sort: () => query, limit: () => query, lean: () => Promise.resolve(batch) };
    const fhrs = new FhrsService();
    const atPostcode = jest.spyOn(fhrs, 'atPostcode').mockResolvedValue([]);
    const byId = jest.spyOn(fhrs, 'byId').mockResolvedValue(null);
    return { service: new HygieneService({ updateOne, find: () => query } as never, fhrs), updateOne, atPostcode, byId };
  };

  it('stores the register id, rating and date of a match', async () => {
    const { service, updateOne, atPostcode } = setup();
    atPostcode.mockResolvedValue([entry({ fhrsId: '77' })]);
    expect(await service.check(business as never)).toBe(true);
    const [filter, update, options] = updateOne.mock.calls[0];
    expect(filter).toEqual({ _id: 'b1', name: 'Golden Dragon', postcode: 'S1 4PP', fhrsId: null, fhrsPickedPostcode: null });
    expect(update.$set).toMatchObject({ fhrsId: '77', fhrsRating: '5', fhrsScheme: 'fhrs', fhrsRatingDate: new Date('2025-03-04T00:00:00Z') });
    expect(options).toEqual({ timestamps: false });
  });

  it('refreshes by id, and takes the old date off while a new inspection is awaited', async () => {
    const { service, updateOne, atPostcode, byId } = setup();
    byId.mockResolvedValue(entry({ fhrsId: '77', rating: 'Awaiting Inspection', ratingDate: '1901-01-01T00:00:00', ratingKey: 'fhis_awaiting_inspection_en-gb' }));
    await service.check({ ...business, fhrsId: '77' } as never);
    expect(atPostcode).not.toHaveBeenCalled();
    expect(updateOne.mock.calls[0][1].$set).toMatchObject({ fhrsRating: 'AwaitingInspection', fhrsScheme: 'fhis' });
    expect(updateOne.mock.calls[0][1].$unset).toEqual({ fhrsRatingDate: 1, fhrsPickedPostcode: 1 });
  });

  it('clears everything when the takeaway left the register', async () => {
    const { service, updateOne } = setup();
    expect(await service.check({ ...business, fhrsId: '77' } as never)).toBe(false);
    expect(Object.keys(updateOne.mock.calls[0][1].$unset).sort()).toEqual(['fhrsId', 'fhrsPickedPostcode', 'fhrsRating', 'fhrsRatingDate', 'fhrsScheme']);
    expect(Object.keys(updateOne.mock.calls[0][1].$set)).toEqual(['fhrsCheckedAt']);
  });

  describe('picked by an admin', () => {
    // The register's name for it would never match
    const other = entry({ fhrsId: '88', name: 'Wok This Way', rating: '1' });
    const picked = { ...business, fhrsId: '88', fhrsPickedPostcode: 'S1 4PP' };

    it('shows at once, whatever name the register has', async () => {
      const { service, updateOne, byId } = setup();
      byId.mockResolvedValue(other);
      expect(await service.pick(business as never, '88')).toEqual(other);
      expect(updateOne.mock.calls[0][1].$set).toMatchObject({ fhrsId: '88', fhrsRating: '1', fhrsPickedPostcode: 'S1 4PP' });
    });

    it('is kept by the nightly check, also after the listing is renamed', async () => {
      const { service, updateOne, byId, atPostcode } = setup();
      byId.mockResolvedValue({ ...other, rating: '4' });
      await service.check({ ...picked, name: 'Silver Phoenix', postcode: 's14pp' } as never);
      expect(atPostcode).not.toHaveBeenCalled();
      expect(updateOne.mock.calls[0][1].$set).toMatchObject({ fhrsId: '88', fhrsRating: '4', fhrsPickedPostcode: 's14pp' });
    });

    it.each([
      ['the takeaway moves', { postcode: 'S1 1AA' }, other],
      ['the entry leaves the register', {}, null],
    ])('ends when %s', async (_, change, known) => {
      const { service, updateOne, byId } = setup();
      byId.mockResolvedValue(known);
      await service.check({ ...picked, ...change } as never);
      expect(updateOne.mock.calls[0][1].$unset).toMatchObject({ fhrsId: 1, fhrsRating: 1, fhrsPickedPostcode: 1 });
    });

    it('goes back to matching by name when taken back', async () => {
      const { service, updateOne, atPostcode } = setup();
      atPostcode.mockResolvedValue([other, entry({ fhrsId: '77' })]);
      expect((await service.unpick(picked as never))?.fhrsId).toBe('77');
      expect(updateOne.mock.calls[0][0]).toMatchObject({ fhrsId: '88', fhrsPickedPostcode: 'S1 4PP' });
      expect(updateOne.mock.calls[0][1].$set).toMatchObject({ fhrsId: '77', fhrsRating: '5' });
      expect(updateOne.mock.calls[0][1].$unset).toEqual({ fhrsPickedPostcode: 1 });
    });

    it('says so when the entry is gone or the listing changed meanwhile', async () => {
      const { service, updateOne, byId } = setup();
      await expect(service.pick(business as never, '88')).rejects.toThrow('no longer on the');
      expect(updateOne).not.toHaveBeenCalled();
      byId.mockResolvedValue(other);
      updateOne.mockResolvedValue({ matchedCount: 0 });
      await expect(service.pick(business as never, '88')).rejects.toThrow('changed at the same moment');
    });
  });

  it('keeps the last rating, and stops, when the register is down', async () => {
    const { service, updateOne, atPostcode } = setup(Array(10).fill(business));
    atPostcode.mockRejectedValue(new Error('down'));
    expect(await service.run({}, 10)).toEqual({ checked: 0, matched: 0 });
    expect(atPostcode).toHaveBeenCalledTimes(3);
    expect(updateOne).not.toHaveBeenCalled();
  });

  it('a missing entry is not an outage', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch');
    fetch.mockResolvedValueOnce(new Response('{"Message":"No establishment found"}', { status: 404 }));
    expect(await new FhrsService().byId('999999999')).toBeNull();
    fetch.mockResolvedValueOnce(new Response('', { status: 500 }));
    await expect(new FhrsService().byId('999999999')).rejects.toThrow('not answering');
    fetch.mockRestore();
  });
});
