import { createHash } from 'node:crypto';
import { htmlToText } from './html.ts';
import { fold, parseLocation } from './location.ts';
import type { RawJob, Remote, Source } from './types.ts';

export const DESCRIPTION_MAX = 1500;

const TRACKING = /^(utm_.*|gh_src|gh_jid_src|lever-source.*|lever-origin|source|src|ref|referrer|fbclid|gclid|mc_cid|mc_eid|_hs.*|trk.*|ashby_.*|campaign)$/i;

/** Canonical form of an apply URL: https, lowercase host, no tracking params, hash or trailing slash. */
export function canonicalUrl(url: string): string {
  try {
    const u = new URL(url.trim());
    u.protocol = 'https:';
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, '');
    u.hash = '';
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    u.searchParams.sort();
    let s = u.toString();
    if (s.endsWith('/') && u.pathname !== '/') s = s.slice(0, -1);
    return s.replace(/\/\?/, '?');
  } catch {
    return url.trim();
  }
}

const ABBREV: [RegExp, string][] = [
  [/\bsr\b/g, 'senior'], [/\bjr\b/g, 'junior'], [/\beng\b/g, 'engineer'], [/\bmgr\b/g, 'manager'],
  [/\bswe\b/g, 'software engineer'], [/\bdev\b/g, 'developer'], [/\bassoc\b/g, 'associate'],
  [/\bvp\b/g, 'vice president'], [/\biii\b/g, '3'], [/\bii\b/g, '2'], [/\biv\b/g, '4'],
];

/** Lowercase, accent-free, punctuation-free title with common abbreviations expanded. */
export function normalizeTitle(title: string): string {
  let s = fold(title).replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9+#]+/g, ' ');
  for (const [re, to] of ABBREV) s = s.replace(re, to);
  return s.replace(/\s+/g, ' ').trim();
}

export function clip(text: string, max = DESCRIPTION_MAX): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const at = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('\n'));
  return (at > max * 0.6 ? cut.slice(0, at + 1) : cut.replace(/\s+\S*$/, '')).trimEnd() + '…';
}

export const descriptionFromHtml = (html: string | null | undefined) => clip(htmlToText(html));

const normCompany = (s: string) =>
  fold(s).replace(/\b(inc|llc|ltd|corp|corporation|co|gmbh|limited|technologies|labs?)\b\.?/g, '').replace(/[^a-z0-9]+/g, '');

/** Fallback dedup key: normalized company + title + city. */
export function contentKey(j: Pick<RawJob, 'company' | 'titleNorm' | 'city' | 'region' | 'country'>): string {
  const place = j.city ? fold(j.city) : `${j.region ?? ''}-${j.country ?? ''}`;
  return createHash('sha1').update(`${normCompany(j.company)}|${j.titleNorm}|${place}`).digest('hex').slice(0, 16);
}

export const toIso = (d: string | number | null | undefined): string | null => {
  if (d === null || d === undefined || d === '') return null;
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? null : t.toISOString();
};

const uniq = (xs: (string | null | undefined)[]) =>
  [...new Set(xs.filter((x): x is string => !!x && !!x.trim()).map((x) => x.trim().toLowerCase()))];

/** Build a RawJob from mapper fields, parsing the location and normalizing text. */
export function makeJob(f: {
  id: string; source: Source; company: string; title: string; location: string; url: string;
  description: string; postedAt: string | null; tags: (string | null | undefined)[];
  remote?: Remote; countryHint?: string | null;
}): RawJob {
  const loc = parseLocation(f.location, { country: f.countryHint });
  const title = f.title.replace(/\s+/g, ' ').trim();
  return {
    id: f.id,
    source: f.source,
    company: f.company.trim(),
    title,
    titleNorm: normalizeTitle(title),
    location: f.location.replace(/\s+/g, ' ').trim(),
    city: loc.city,
    region: loc.region,
    country: loc.country,
    remote: f.remote ?? loc.remote,
    description: f.description,
    url: f.url,
    postedAt: f.postedAt,
    tags: uniq(f.tags),
  };
}

/** Keep jobs in Canada or the US, and remote jobs with no country (open worldwide). */
export const isNorthAmerican = (j: Pick<RawJob, 'country' | 'remote'>) =>
  j.country === 'CA' || j.country === 'US' || (j.country === null && j.remote === 'remote');
