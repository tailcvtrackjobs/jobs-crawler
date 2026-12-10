// Parse free-text job locations ("Toronto, ON", "Remote - Canada", "San Francisco, CA, United States",
// "Hybrid - Austin, Texas") into city, region (province/state code) and ISO2 country. Pure.
import type { Remote } from './types.ts';

export const fold = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export const PROVINCES: Record<string, string> = {
  ON: 'ontario', QC: 'quebec', BC: 'british columbia', AB: 'alberta', MB: 'manitoba', SK: 'saskatchewan',
  NS: 'nova scotia', NB: 'new brunswick', NL: 'newfoundland and labrador', PE: 'prince edward island',
  YT: 'yukon', NT: 'northwest territories', NU: 'nunavut',
};

export const STATES: Record<string, string> = {
  AL: 'alabama', AK: 'alaska', AZ: 'arizona', AR: 'arkansas', CA: 'california', CO: 'colorado',
  CT: 'connecticut', DE: 'delaware', DC: 'district of columbia', FL: 'florida', GA: 'georgia', HI: 'hawaii',
  ID: 'idaho', IL: 'illinois', IN: 'indiana', IA: 'iowa', KS: 'kansas', KY: 'kentucky', LA: 'louisiana',
  ME: 'maine', MD: 'maryland', MA: 'massachusetts', MI: 'michigan', MN: 'minnesota', MS: 'mississippi',
  MO: 'missouri', MT: 'montana', NE: 'nebraska', NV: 'nevada', NH: 'new hampshire', NJ: 'new jersey',
  NM: 'new mexico', NY: 'new york', NC: 'north carolina', ND: 'north dakota', OH: 'ohio', OK: 'oklahoma',
  OR: 'oregon', PA: 'pennsylvania', RI: 'rhode island', SC: 'south carolina', SD: 'south dakota',
  TN: 'tennessee', TX: 'texas', UT: 'utah', VT: 'vermont', VA: 'virginia', WA: 'washington',
  WV: 'west virginia', WI: 'wisconsin', WY: 'wyoming', PR: 'puerto rico',
};

const invert = (m: Record<string, string>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [v, k]));
const PROVINCE_BY_NAME: Record<string, string> = { ...invert(PROVINCES), newfoundland: 'NL', 'pei': 'PE', 'québec': 'QC' };
const STATE_BY_NAME: Record<string, string> = invert(STATES);

const COUNTRIES: Record<string, string> = {
  canada: 'CA', 'united states': 'US', 'united states of america': 'US', usa: 'US', us: 'US', 'u.s.': 'US',
  'u.s.a.': 'US', 'u.s': 'US', america: 'US',
  'united kingdom': 'GB', uk: 'GB', england: 'GB', scotland: 'GB', ireland: 'IE', germany: 'DE', france: 'FR',
  spain: 'ES', portugal: 'PT', netherlands: 'NL', belgium: 'BE', switzerland: 'CH', austria: 'AT', italy: 'IT',
  poland: 'PL', sweden: 'SE', denmark: 'DK', norway: 'NO', finland: 'FI', 'czech republic': 'CZ', czechia: 'CZ',
  romania: 'RO', ukraine: 'UA', israel: 'IL', india: 'IN', singapore: 'SG', japan: 'JP', 'south korea': 'KR',
  korea: 'KR', china: 'CN', 'hong kong': 'HK', taiwan: 'TW', philippines: 'PH', australia: 'AU',
  'new zealand': 'NZ', mexico: 'MX', brazil: 'BR', argentina: 'AR', colombia: 'CO', chile: 'CL',
  'united arab emirates': 'AE', uae: 'AE', 'south africa': 'ZA', nigeria: 'NG', kenya: 'KE', egypt: 'EG',
  turkey: 'TR', greece: 'GR', hungary: 'HU', serbia: 'RS', estonia: 'EE', lithuania: 'LT', latvia: 'LV',
};

// Cities that often appear without a region. [region, country]
const CITIES: Record<string, [string, string]> = {
  toronto: ['ON', 'CA'], ottawa: ['ON', 'CA'], waterloo: ['ON', 'CA'], kitchener: ['ON', 'CA'],
  mississauga: ['ON', 'CA'], hamilton: ['ON', 'CA'], markham: ['ON', 'CA'], montreal: ['QC', 'CA'],
  'quebec city': ['QC', 'CA'], laval: ['QC', 'CA'], gatineau: ['QC', 'CA'], vancouver: ['BC', 'CA'],
  burnaby: ['BC', 'CA'], victoria: ['BC', 'CA'], calgary: ['AB', 'CA'], edmonton: ['AB', 'CA'],
  winnipeg: ['MB', 'CA'], regina: ['SK', 'CA'], saskatoon: ['SK', 'CA'], halifax: ['NS', 'CA'],
  fredericton: ['NB', 'CA'], "st. john's": ['NL', 'CA'],
  'new york': ['NY', 'US'], 'new york city': ['NY', 'US'], nyc: ['NY', 'US'], brooklyn: ['NY', 'US'],
  'san francisco': ['CA', 'US'], 'los angeles': ['CA', 'US'], 'san diego': ['CA', 'US'], 'san jose': ['CA', 'US'],
  'palo alto': ['CA', 'US'], 'mountain view': ['CA', 'US'], 'menlo park': ['CA', 'US'], oakland: ['CA', 'US'],
  'sunnyvale': ['CA', 'US'], 'santa clara': ['CA', 'US'], 'bay area': ['CA', 'US'], 'sf bay area': ['CA', 'US'],
  seattle: ['WA', 'US'], bellevue: ['WA', 'US'], redmond: ['WA', 'US'], boston: ['MA', 'US'],
  cambridge: ['MA', 'US'], chicago: ['IL', 'US'], austin: ['TX', 'US'], dallas: ['TX', 'US'],
  houston: ['TX', 'US'], denver: ['CO', 'US'], boulder: ['CO', 'US'], atlanta: ['GA', 'US'], miami: ['FL', 'US'],
  'washington dc': ['DC', 'US'], 'washington d.c.': ['DC', 'US'], philadelphia: ['PA', 'US'],
  pittsburgh: ['PA', 'US'], phoenix: ['AZ', 'US'], portland: ['OR', 'US'], 'salt lake city': ['UT', 'US'],
  minneapolis: ['MN', 'US'], detroit: ['MI', 'US'], nashville: ['TN', 'US'], raleigh: ['NC', 'US'],
  charlotte: ['NC', 'US'], 'las vegas': ['NV', 'US'], 'st. louis': ['MO', 'US'], 'kansas city': ['MO', 'US'],
  columbus: ['OH', 'US'], 'jersey city': ['NJ', 'US'], baltimore: ['MD', 'US'], 'san antonio': ['TX', 'US'],
  'washington': ['DC', 'US'],
};

const REMOTE_RE = /\b(remote|work from home|wfh|anywhere|distributed|telecommute)\b/;
const HYBRID_RE = /\bhybrid\b/;
const ONSITE_RE = /\b(on-?site|in[- ]office)\b/;
const NOISE_RE = /\b(fully|remote|hybrid|on-?site|in[- ]office|work from home|wfh|anywhere|distributed|telecommute|first|friendly|only|based|or|and|hq|headquarters|office|area|metro|greater|region|travel|required|optional|eligible|preferred)\b/g;

export type ParsedLocation = { city: string | null; region: string | null; country: string | null; remote: Remote };

const title = (s: string) => s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());

function parseSegment(seg: string): Omit<ParsedLocation, 'remote'> {
  const raw = fold(seg).replace(NOISE_RE, ' ');
  const tokens = raw
    .split(/[,()/|•·]| - | – | — |^-|-$|\s-(?=\w)|(?<=\w)-\s/)
    .map((t) => t.replace(/[\s.]+$/, '').replace(/^[\s\-–:]+|[\s\-–:]+$/g, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  let city: string | null = null;
  let region: string | null = null;
  let country: string | null = null;
  const hasProvince = tokens.some((t) => PROVINCES[t.toUpperCase()] || PROVINCE_BY_NAME[t]);
  tokens.forEach((t, i) => {
    const up = t.toUpperCase();
    const only = tokens.length === 1;
    if (COUNTRIES[t]) {
      country ??= COUNTRIES[t];
      return;
    }
    if (t === 'ca') {
      // "Toronto, ON, CA" → Canada; "San Francisco, CA" → California.
      if (hasProvince && i === tokens.length - 1) country ??= 'CA';
      else if (!region && (i > 0 || only)) { region = 'CA'; country ??= 'US'; }
      return;
    }
    if (i > 0 || only) {
      if (!region && up.length === 2 && PROVINCES[up]) { region = up; country ??= 'CA'; return; }
      if (!region && up.length === 2 && STATES[up]) { region = up; country ??= 'US'; return; }
    }
    // Full names: "Ontario, Canada" is a province; "New York, NY" and "Washington, DC" are cities.
    const nameOk = i > 0 || !CITIES[t];
    if (!region && nameOk && PROVINCE_BY_NAME[t]) { region = PROVINCE_BY_NAME[t]; country ??= 'CA'; return; }
    if (!region && nameOk && STATE_BY_NAME[t]) { region = STATE_BY_NAME[t]; country ??= 'US'; return; }
    if (!city && i < tokens.length && !/^\d/.test(t)) city = t;
  });
  if (city) {
    const known = CITIES[city];
    if (known && (!country || country === known[1]) && (!region || region === known[0])) {
      region ??= known[0];
      country ??= known[1];
    }
  }
  return { city: city ? title(city) : null, region, country };
}

/**
 * Parse a location string. Multi-location strings ("Toronto; New York") use the first part that
 * lands in Canada or the US, else the first part. `hint` is a structured country from the ATS.
 */
export function parseLocation(text: string | null | undefined, hint?: { country?: string | null }): ParsedLocation {
  const s = (text ?? '').trim();
  const f = fold(s);
  const remote: Remote = HYBRID_RE.test(f) ? 'hybrid' : REMOTE_RE.test(f) ? 'remote' : ONSITE_RE.test(f) ? 'onsite' : null;
  const segments = s.split(/;|\s+\|\s+|\n| or (?=[A-Z])/).map((x) => x.trim()).filter(Boolean);
  const parsed = segments.map(parseSegment);
  let best = parsed.find((p) => p.country === 'CA' || p.country === 'US') ?? parsed[0] ?? { city: null, region: null, country: null };
  const hintIso = hint?.country ? countryIso(hint.country) : null;
  if (hintIso && !best.country) best = { ...best, country: hintIso };
  return { ...best, remote };
}

/** "United States" / "USA" / "US" / "Canada" / "CA" → ISO2, else null. */
export function countryIso(name: string): string | null {
  const t = fold(name).trim();
  if (t.length === 2) return t.toUpperCase();
  return COUNTRIES[t] ?? null;
}
