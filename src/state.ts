import { canonicalUrl } from './normalize.ts';
import { feedOf, type Job, type RawJob } from './types.ts';

export type Misses = Record<string, number>;

export type MergeOpts = {
  now: string;
  /** Feeds fetched successfully this run ("greenhouse:stripe", "usajobs"). */
  okFeeds: Set<string>;
  maxMisses?: number;
  maxAgeDays?: number;
  /**
   * Longer limit for the employer's own board (Greenhouse, Lever, Ashby): a job still listed there is
   * open whatever its posting date says, while aggregated copies (freehire, USAJOBS) go stale.
   */
  boardMaxAgeDays?: number;
  /** Drop a carried-over job whose feed has not answered for this long. */
  maxStaleDays?: number;
};

const DAY = 86_400_000;
const BOARD_SOURCES = new Set<string>(['greenhouse', 'lever', 'ashby']);
const ageDays = (iso: string, now: string) => (Date.parse(now) - Date.parse(iso)) / DAY;

/**
 * Combine this run's jobs with the previous output. Seen jobs keep their firstSeen and get
 * lastSeen = now. A previous job missing from a feed that answered gets one miss; at `maxMisses`
 * (2) it is dropped. Jobs from feeds that failed are kept untouched. Jobs posted (or first seen)
 * more than `maxAgeDays` (60) ago are dropped; jobs from an employer's own board get `boardMaxAgeDays` (180).
 */
export function mergeRuns(prev: Job[], prevMisses: Misses, current: RawJob[], o: MergeOpts): { jobs: Job[]; misses: Misses } {
  const { now, okFeeds, maxMisses = 2, maxAgeDays = 60, boardMaxAgeDays = 180, maxStaleDays = 7 } = o;
  const prevById = new Map(prev.map((j) => [j.id, j]));
  const prevByUrl = new Map(prev.map((j) => [canonicalUrl(j.url), j]));
  const seen = new Set<string>();
  const jobs: Job[] = [];
  const misses: Misses = {};

  for (const r of current) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    const old = prevById.get(r.id) ?? prevByUrl.get(canonicalUrl(r.url));
    jobs.push({ ...r, firstSeen: old?.firstSeen ?? now, lastSeen: now });
  }
  for (const p of prev) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    const n = (prevMisses[p.id] ?? 0) + (okFeeds.has(feedOf(p.id)) ? 1 : 0);
    if (n >= maxMisses) continue;
    if (ageDays(p.lastSeen, now) > maxStaleDays) continue;
    if (n > 0) misses[p.id] = n;
    jobs.push(p);
  }
  const limit = (j: Job) => (BOARD_SOURCES.has(j.source) ? Math.max(maxAgeDays, boardMaxAgeDays) : maxAgeDays);
  return { jobs: jobs.filter((j) => ageDays(j.postedAt ?? j.firstSeen, now) <= limit(j)), misses };
}
