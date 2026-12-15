import { canonicalUrl, contentKey } from './normalize.ts';
import type { Job, Source } from './types.ts';

// Lower is better: the employer's own ATS copy wins over aggregated copies.
const RANK: Record<Source, number> = { greenhouse: 0, lever: 0, ashby: 0, usajobs: 1, freehire: 2 };

const earliest = (a: string | null, b: string | null) => (!a ? b : !b ? a : a < b ? a : b);
const latest = (a: string, b: string) => (a > b ? a : b);

/** Fold `other` into `keep`: keep's fields win, gaps are filled, dates widen, tags union. */
function merge(keep: Job, other: Job): Job {
  return {
    ...keep,
    city: keep.city ?? other.city,
    region: keep.region ?? other.region,
    country: keep.country ?? other.country,
    remote: keep.remote ?? other.remote,
    description: keep.description.length >= 200 || keep.description.length >= other.description.length ? keep.description : other.description,
    postedAt: earliest(keep.postedAt, other.postedAt),
    firstSeen: earliest(keep.firstSeen, other.firstSeen)!,
    lastSeen: latest(keep.lastSeen, other.lastSeen),
    tags: [...new Set([...keep.tags, ...other.tags])],
  };
}

/**
 * Merge duplicates: first by canonical apply URL, then by normalized company + title + city.
 * The direct ATS copy is kept; among equals the earlier one in the input wins.
 */
export function dedupe(jobs: Job[]): Job[] {
  const out: Job[] = [];
  const byUrl = new Map<string, number>();
  const byKey = new Map<string, number>();
  for (const j of jobs) {
    const u = canonicalUrl(j.url);
    const k = contentKey(j);
    const at = byUrl.get(u) ?? byKey.get(k);
    if (at === undefined) {
      byUrl.set(u, out.length);
      byKey.set(k, out.length);
      out.push(j);
      continue;
    }
    const cur = out[at];
    out[at] = RANK[j.source] < RANK[cur.source] ? merge(j, cur) : merge(cur, j);
    byUrl.set(u, at);
    byKey.set(k, at);
  }
  return out;
}
