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
