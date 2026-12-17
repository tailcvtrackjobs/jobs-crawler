// freehire.me Jobs API (https://freehire.me/docs/api), original-links endpoint of the paid API plan.
// Optional: runs only when FREEHIRE_API_TOKEN is set. For each city in data/freehire-cities.json it
// reads the newest postings of each slice in data/freehire-slices.json (tech, healthcare,
// management…), sort=created_at desc, 100 per request with offset pagination.
import { getJson } from '../http.ts';
import { descriptionFromHtml, makeJob, toIso } from '../normalize.ts';
import type { RawJob, Remote } from '../types.ts';

export const FREEHIRE_API = 'https://freehire.me/api/v1';
/** API maximum page size. */
export const PAGE = 100;
/** API rule: offset + limit ≤ 10000. */
export const MAX_WINDOW = 10_000;

/** A named set of freehire filters (comma = any of), e.g. { category: "healthcare" }. */
export type FreehireSlice = { name: string; params: Record<string, string> };
/** The API allows 2 requests per second for calls that carry `offset`; stay just under it. */
export const REQUEST_GAP_MS = 550;

export type FreehireCity = { name: string; country: 'US' | 'CA'; region: string; city?: string; population?: number };

export type FreehireJob = {
  public_slug: string; title: string; company: string; url?: string; source_url?: string; apply_url?: string;
  location?: string; source?: string; team?: string; description?: string;
  countries?: string[]; cities?: string[]; work_mode?: 'remote' | 'hybrid' | 'onsite';
  employment_type?: string; category?: string; experience_level?: string; skills?: string[];
  posted_at?: string | null; created_at?: string | null;
};
export type FreehirePage = {
  data?: FreehireJob[];
  meta?: { total?: number; limit?: number; offset?: number; ignored_params?: { param: string }[]; ignored_values?: unknown };
};

/** "Montréal" → "Montreal": the schema's city is accent-free. */
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const slugOf = (s: string) => plain(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** The feed id of one city, e.g. "freehire:fort-worth". Jobs are "freehire:fort-worth:<public_slug>". */
export const freehireFeed = (c: FreehireCity) => `freehire:${slugOf(c.name)}`;

/**
 * Map one page of `/data/jobs/search` for `city`. A posting whose stated countries do not include
 * the city's country, or whose parsed state/province differs, is a same-named city elsewhere and is
 * left out.
 */
export function mapFreehire(page: FreehirePage, city: FreehireCity): RawJob[] {
  const out: RawJob[] = [];
  for (const j of page.data ?? []) {
    const countries = (j.countries ?? []).map((c) => c.toUpperCase());
    if (countries.length && !countries.includes(city.country)) continue;
    const url = j.url || j.source_url || j.apply_url;
    if (!url || !j.title) continue;
    const remote: Remote = j.work_mode ?? null;
    const job = makeJob({
      id: `${freehireFeed(city)}:${j.public_slug}`,
      source: 'freehire',
      company: j.company || 'Unknown',
      title: j.title,
      location: j.location ?? '',
      url,
      description: descriptionFromHtml(j.description),
      postedAt: toIso(j.posted_at ?? j.created_at),
      tags: [j.team, j.category, j.employment_type, j.experience_level, ...(j.skills ?? []).slice(0, 8)],
      remote: remote ?? undefined,
      countryHint: city.country,
    });
    if (job.region && job.region !== city.region) continue;
    if (job.country && job.country !== city.country) continue;
    // The location string is often just "Fort Worth" or empty: fill in what the filter guarantees.
    if (!job.city || !job.region) {
      job.city = job.city ?? plain(city.city ?? city.name);
      job.region = city.region;
    }
    job.country = city.country;
    out.push(job);
  }
  return out;
}

/** Query string of one page: the city, the slice's filters, newest first, first recorded within `days`. */
export function pageQuery(city: FreehireCity, slice: FreehireSlice, days: number, offset: number, pageSize: number): string {
  return new URLSearchParams({
    ...slice.params,
    cities: city.name,
    sort: 'created_at',
    order: 'desc',
    open_within_days: String(days),
    limit: String(pageSize),
    offset: String(offset),
  }).toString();
}

export type GetPage = (query: string) => Promise<FreehirePage>;

const apiGet = (token: string): GetPage => (query) =>
  getJson<FreehirePage>(`${FREEHIRE_API}/jobs/search?${query}`, {
    headers: { Authorization: `Bearer ${token}` },
    hostGapMs: REQUEST_GAP_MS,
    timeoutMs: 60_000,
  });

/**
 * Newest postings in one city: each slice is read up to `perSlice` rows (capped at the API's
 * 10,000-row window), first recorded by freehire within `days`; a posting in two slices is kept once.
 * Throws on any request failure, so a partly read city counts as failed and its jobs from the
 * previous run are kept rather than counted as missing.
 */
export async function fetchFreehireCity(
  token: string,
  city: FreehireCity,
  slices: FreehireSlice[],
  perSlice: number,
  days: number,
  get: GetPage = apiGet(token),
): Promise<RawJob[]> {
  const out = new Map<string, RawJob>();
  const limit = Math.min(perSlice, MAX_WINDOW);
  for (const slice of slices) {
    for (let offset = 0; offset < limit; offset += PAGE) {
      const pageSize = Math.min(PAGE, limit - offset);
      const page = await get(pageQuery(city, slice, days, offset, pageSize));
      // An ignored parameter silently widens the search to the whole catalogue: refuse the answer.
      if (page.meta?.ignored_params?.length || page.meta?.ignored_values) {
        throw new Error(`freehire ignored ${JSON.stringify(page.meta.ignored_params ?? page.meta.ignored_values)} (slice ${slice.name})`);
      }
      const rows = page.data ?? [];
      for (const j of mapFreehire(page, city)) out.set(j.id, out.get(j.id) ?? j);
      if (rows.length < pageSize || (page.meta?.total ?? Infinity) <= offset + rows.length) break;
    }
  }
  return [...out.values()];
}
