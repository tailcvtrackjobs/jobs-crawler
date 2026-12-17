import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { SCHEMA_VERSION, type Job } from './types.ts';

export const MAX_GZ_BYTES = 4_500_000;
/**
 * A Canadian or US bucket over this size (gzipped) is split by province/state, so the app reads only
 * the user's region (a Montreal search no longer downloads all of Canada). Remote is never split
 * below MAX_GZ_BYTES: every search reads all of it.
 */
export const REGION_SPLIT_BYTES = 1_500_000;

export type ShardFile = {
  name: string;
  /** "ca", "us" or "remote". */
  bucket: string;
  /** Region codes (ON, NY…) in this file, or country codes for remote shards; null = whole bucket. */
  regions: string[] | null;
  count: number;
  bytes: number;
  sha256: string;
};
export type Built = { file: ShardFile; data: Buffer };

export const bucketOf = (j: Job) => (j.remote === 'remote' ? 'remote' : j.country === 'CA' ? 'ca' : 'us');

const sortJobs = (jobs: Job[]) =>
  [...jobs].sort((a, b) => (b.postedAt ?? b.firstSeen).localeCompare(a.postedAt ?? a.firstSeen) || a.id.localeCompare(b.id));

function build(name: string, bucket: string, regions: string[] | null, jobs: Job[], generatedAt: string): Built {
  const body = JSON.stringify({ schemaVersion: SCHEMA_VERSION, generatedAt, bucket, regions, jobs: sortJobs(jobs) });
  const data = gzipSync(body, { level: 9 });
  return {
    data,
    file: { name, bucket, regions, count: jobs.length, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') },
  };
}

/** Split `jobs` in halves until every part fits. Names: base-1, base-2… */
function chunk(base: string, bucket: string, regions: string[] | null, jobs: Job[], at: string, max: number): Built[] {
  const whole = build(`${base}.json.gz`, bucket, regions, jobs, at);
  if (whole.data.length <= max || jobs.length < 2) return [whole];
  const parts = Math.ceil(whole.data.length / (max * 0.9));
  const sorted = sortJobs(jobs);
  const size = Math.ceil(sorted.length / parts);
  return Array.from({ length: parts }, (_, i) => build(`${base}-${i + 1}.json.gz`, bucket, regions, sorted.slice(i * size, (i + 1) * size), at));
}

/**
 * Shard jobs into jobs-ca / jobs-us / jobs-remote. A ca/us bucket over `regionSplit` bytes gzipped
 * (remote: over `max`) is split by region (province/state; remote by country), and a region still
 * over `max` is split into numbered parts.
 */
export function shard(jobs: Job[], generatedAt: string, max = MAX_GZ_BYTES, regionSplit = REGION_SPLIT_BYTES): Built[] {
  const out: Built[] = [];
  for (const bucket of ['ca', 'us', 'remote']) {
    const inBucket = jobs.filter((j) => bucketOf(j) === bucket);
    const whole = build(`jobs-${bucket}.json.gz`, bucket, null, inBucket, generatedAt);
    if (whole.data.length <= (bucket === 'remote' ? max : Math.min(max, regionSplit))) {
      out.push(whole);
      continue;
    }
    const groups = new Map<string, Job[]>();
    for (const j of inBucket) {
      const g = (bucket === 'remote' ? j.country ?? 'any' : j.region ?? 'other').toLowerCase();
      const arr = groups.get(g);
      if (arr) arr.push(j);
      else groups.set(g, [j]);
    }
    for (const [g, js] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
      out.push(...chunk(`jobs-${bucket}-${g}`, bucket, [g.toUpperCase()], js, generatedAt, max));
    }
  }
  return out;
}
