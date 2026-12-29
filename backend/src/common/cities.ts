// The city a takeaway is listed under in the directory. It comes from the postcode, not from the `town` on the
// listing: that is whatever the takeaway's address says, so it can be a district (Digbeth), a neighbouring town
// (Oldbury), a street or a typing mistake.

// The city each postcode area (the letters a postcode starts with) belongs to. London's outer areas are London.
const POSTCODE_CITIES: Record<string, string> = {
  AB: 'Aberdeen', AL: 'St Albans', B: 'Birmingham', BA: 'Bath', BB: 'Blackburn', BD: 'Bradford', BH: 'Bournemouth',
  BL: 'Bolton', BN: 'Brighton', BR: 'London', BS: 'Bristol', BT: 'Belfast', CA: 'Carlisle', CB: 'Cambridge',
  CF: 'Cardiff', CH: 'Chester', CM: 'Chelmsford', CO: 'Colchester', CR: 'London', CT: 'Canterbury', CV: 'Coventry',
  CW: 'Crewe', DA: 'Dartford', DD: 'Dundee', DE: 'Derby', DG: 'Dumfries', DH: 'Durham', DL: 'Darlington',
  DN: 'Doncaster', DT: 'Dorchester', DY: 'Dudley', E: 'London', EC: 'London', EH: 'Edinburgh', EN: 'London',
  EX: 'Exeter', FK: 'Falkirk', FY: 'Blackpool', G: 'Glasgow', GL: 'Gloucester', GU: 'Guildford', GY: 'Guernsey',
  HA: 'London', HD: 'Huddersfield', HG: 'Harrogate', HP: 'Hemel Hempstead', HR: 'Hereford', HS: 'Stornoway',
  HU: 'Hull', HX: 'Halifax', IG: 'London', IM: 'Isle of Man', IP: 'Ipswich', IV: 'Inverness', JE: 'Jersey',
  KA: 'Kilmarnock', KT: 'London', KW: 'Kirkwall', KY: 'Kirkcaldy', L: 'Liverpool', LA: 'Lancaster',
  LD: 'Llandrindod Wells', LE: 'Leicester', LL: 'Llandudno', LN: 'Lincoln', LS: 'Leeds', LU: 'Luton',
  M: 'Manchester', ME: 'Medway', MK: 'Milton Keynes', ML: 'Motherwell', N: 'London', NE: 'Newcastle upon Tyne',
  NG: 'Nottingham', NN: 'Northampton', NP: 'Newport', NR: 'Norwich', NW: 'London', OL: 'Oldham', OX: 'Oxford',
  PA: 'Paisley', PE: 'Peterborough', PH: 'Perth', PL: 'Plymouth', PO: 'Portsmouth', PR: 'Preston', RG: 'Reading',
  RH: 'Redhill', RM: 'London', S: 'Sheffield', SA: 'Swansea', SE: 'London', SG: 'Stevenage', SK: 'Stockport',
  SL: 'Slough', SM: 'London', SN: 'Swindon', SO: 'Southampton', SP: 'Salisbury', SR: 'Sunderland',
  SS: 'Southend-on-Sea', ST: 'Stoke-on-Trent', SW: 'London', SY: 'Shrewsbury', TA: 'Taunton', TD: 'Galashiels',
  TF: 'Telford', TN: 'Tonbridge', TQ: 'Torquay', TR: 'Truro', TS: 'Middlesbrough', TW: 'London', UB: 'London',
  W: 'London', WA: 'Warrington', WC: 'London', WD: 'Watford', WF: 'Wakefield', WN: 'Wigan', WR: 'Worcester',
  WS: 'Walsall', WV: 'Wolverhampton', YO: 'York', ZE: 'Lerwick',
};

// The districts whose post town is that city: the rest of its area's towns are places of their own, as Redditch (B97) is
// not in Birmingham. Areas left out have none. From Royal Mail's post towns, as Wikipedia's "List of postcode districts
// in the United Kingdom" gives them.
const CITY_DISTRICTS: Record<string, string> = {
  AB: '10-12 15-16 21-25', AL: '1-4', B: '1-21 23-38 40 42-48', BA: '1-2', BB: '1-2 6', BD: '1-15', BH: '1-11',
  BL: '1-7 11', BN: '1-2 41-42 45 50-51', BS: '0-11 13-16 20 30-32 34-37 39-41 48-49', BT: '1-17', CA: '1-6',
  CB: '1-5 21-25', CF: '3 5 10-11 14-15 23-24', CH: '1-4', CM: '1-3', CO: '1-7', CT: '1-4', CV: '1-7', CW: '1-4',
  DA: '1-2 4', DD: '1-5', DE: '1 3 21-24 65 72-74', DG: '1-2', DH: '1 6-7', DL: '1-3', DN: '1-12', DT: '1-2',
  DY: '1-3', E: '1-20', EC: '1-4', EH: '1-13 15-17', EX: '1-6', FK: '1-2', FY: '0-4',
  G: '1-5 9 11-15 20-23 31-34 40-46 51-53', GL: '1-4 19', GU: '1-5', GY: '1-10', HD: '1-5 7-8', HG: '1-3', HP: '1-3',
  HR: '1-4', HS: '1', HU: '1-12', HX: '2-4', IM: '1-9', IP: '1-10', IV: '1-3 5 13 63', JE: '1-5', KA: '1-3', KW: '15',
  KY: '1-2', L: '1-19 21-29 31-33 36-38', LA: '1-2', LD: '1', LE: '1-9 19', LL: '30', LN: '1-6', LS: '1-20 25-27',
  LU: '1-4', M: '1-2 4 8-9 11-32 34-35 38 40-41 43-46', MK: '1-15 17 19', ML: '1', N: '1-22', NE: '1-7 12-13 15-20 27',
  NG: '1-16', NN: '1-7', NP: '10-11 18-20', NR: '1-16', NW: '1-11', OL: '1-4 8-9', OX: '1-4 33 44', PA: '1-3',
  PE: '1-8', PH: '1-2 14', PL: '1-9', PO: '1-3 6', PR: '0-5', RG: '1-2 4-8 10 30-31', RH: '1',
  S: '1-14 17 20-21 25-26 35-36', SA: '1-9', SE: '1-28', SG: '1-2', SK: '1-7 12', SL: '1-3', SN: '1-6 25-26',
  SO: '14-19 30-32 45 52', SP: '1-5', SR: '1-6', SS: '2-3', ST: '1-4 6-12', SW: '1-20', SY: '1-5', TA: '1-4', TD: '1',
  TF: '1-8', TN: '9-12', TQ: '1-2', TR: '1-4', TS: '1-9', W: '1-14', WA: '1-5', WC: '1-2', WD: '17-19 24-25', WF: '1-4',
  WN: '1-6', WR: '1-8', WS: '1-6 8-9', WV: '2-11', YO: '1 10 19 23-24 26 30-32 41-43 51 60-62',
};

export interface City {
  name: string;
  /** Its page: /takeaways/{slug} */
  slug: string;
}

/** A city from the admin's Cities & areas page. */
export interface CityArea {
  name: string;
  slug: string;
  postcodeDistricts?: string[];
}

/** "West Bromwich", "west bromwich" and "west-bromwich" are one address. */
export const citySlug = (name: string) => name.trim().toLowerCase().replace(/[\s-]+/g, '-');

/**
 * The city that ends a listing's address, after its town or area: Birmingham for one in Rednal or Digbeth. None for a
 * town with addresses of its own (Redditch, West Bromwich), unless the listing's address names the city itself.
 */
export function addressCity(listing: { address?: string; town?: string; postcodeArea?: string }): string | undefined {
  const [, letters, number] = /^([A-Z]{1,2})(\d{1,2})/.exec(listing.postcodeArea ?? '') ?? [];
  const city = POSTCODE_CITIES[letters];
  if (!city) return undefined;
  const within = CITY_DISTRICTS[letters]?.split(' ').some((range) => {
    const [first, last = first] = range.split('-').map(Number);
    return Number(number) >= first && Number(number) <= last;
  });
  const named = [...(listing.address ?? '').split(','), listing.town ?? ''].some((part) => citySlug(part) === citySlug(city));
  return within || named ? city : undefined;
}

/**
 * The city of a postcode district ("B69" → Birmingham). A city that admins gave the district to comes first, so they
 * can list a town on its own: Whitby with YO21, which would otherwise be York.
 */
export function cityOf(district: string | null | undefined, areas: CityArea[]): City | undefined {
  if (!district) return undefined;
  const chosen = areas.find((a) => a.postcodeDistricts?.includes(district));
  if (chosen) return { name: chosen.name, slug: citySlug(chosen.slug) };
  const name = POSTCODE_CITIES[/^[A-Z]{1,2}(?=\d)/.exec(district)?.[0] ?? ''];
  if (!name) return undefined;
  const slug = citySlug(name);
  // Spelt as admins spell it, when they set the same city up
  return { name: areas.find((a) => citySlug(a.slug) === slug)?.name ?? name, slug };
}
