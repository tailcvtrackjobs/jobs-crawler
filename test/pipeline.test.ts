import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { canonicalUrl, clip, normalizeTitle } from '../src/normalize.ts';
import { dedupe } from '../src/dedupe.ts';
import { mergeRuns } from '../src/state.ts';
import { shard } from '../src/output.ts';
import type { Job, RawJob } from '../src/types.ts';

const raw = (o: Partial<RawJob> & { id: string }): RawJob => ({
  source: 'greenhouse', company: 'Acme', title: 'Engineer', titleNorm: 'engineer', location: 'Toronto, ON',
  city: 'Toronto', region: 'ON', country: 'CA', remote: null, description: 'd', url: `https://x.test/${o.id}`,
  postedAt: null, tags: [], ...o,
});
const job = (o: Partial<Job> & { id: string }): Job => ({ firstSeen: '2026-12-01T00:00:00.000Z', lastSeen: '2026-12-01T00:00:00.000Z', ...raw(o), ...o });

test('canonicalUrl strips tracking params, hash, www and trailing slash', () => {
  assert.equal(
    canonicalUrl('http://WWW.Example.com/jobs/1/?utm_source=x&gh_src=y&b=2&a=1#apply'),
    'https://example.com/jobs/1?a=1&b=2',
  );
  assert.equal(canonicalUrl('https://jobs.lever.co/acme/123?lever-source=LinkedIn'), 'https://jobs.lever.co/acme/123');
});

test('normalizeTitle', () => {
  assert.equal(normalizeTitle('Sr. Software Eng II (Remote)'), 'senior software engineer 2');
  assert.equal(normalizeTitle('Développeur·se C++'), 'developpeur se c++');
});

test('clip trims long text to ~1500 chars at a sentence', () => {
  const long = 'Sentence here. '.repeat(200);
  const c = clip(long);
  assert.ok(c.length <= 1501 && c.endsWith('…'));
});

test('dedupe merges by canonical URL, then by company+title+city, preferring the ATS copy', () => {
  const a = job({ id: 'usajobs::1', source: 'usajobs', url: 'https://x.test/a?utm_source=z', tags: ['gov'], firstSeen: '2026-11-01T00:00:00.000Z' });
  const b = job({ id: 'greenhouse:acme:1', url: 'https://x.test/a', tags: ['eng'] });
  const c = job({ id: 'lever:acme:9', source: 'lever', company: 'Acme Inc.', url: 'https://other.test/9', city: 'toronto' });
  const d = job({ id: 'greenhouse:acme:2', city: 'Ottawa', url: 'https://x.test/d' });
  const out = dedupe([a, b, c, d]);
  assert.equal(out.length, 2);
  assert.equal(out[0].id, 'greenhouse:acme:1');
  assert.deepEqual(out[0].tags, ['eng', 'gov']);
  assert.equal(out[0].firstSeen, '2026-11-01T00:00:00.000Z');
  assert.equal(out[1].id, 'greenhouse:acme:2');
});

test('liveness: firstSeen kept, misses counted only for feeds that answered, dropped after 2', () => {
  const now = '2026-12-09T06:00:00.000Z';
  const prev = [
    job({ id: 'greenhouse:acme:1', firstSeen: '2026-11-25T00:00:00.000Z' }),
    job({ id: 'greenhouse:acme:2', lastSeen: '2026-12-08T06:00:00.000Z' }),
    job({ id: 'greenhouse:acme:3', lastSeen: '2026-12-08T06:00:00.000Z' }),
    job({ id: 'lever:down:1', lastSeen: '2026-12-08T06:00:00.000Z' }),
  ];
  const okFeeds = new Set(['greenhouse:acme']);
  const r = mergeRuns(prev, { 'greenhouse:acme:3': 1 }, [raw({ id: 'greenhouse:acme:1' }), raw({ id: 'greenhouse:acme:9' })], { now, okFeeds });
  const ids = r.jobs.map((j) => j.id).sort();
  assert.deepEqual(ids, ['greenhouse:acme:1', 'greenhouse:acme:2', 'greenhouse:acme:9', 'lever:down:1']);
  const one = r.jobs.find((j) => j.id === 'greenhouse:acme:1')!;
  assert.equal(one.firstSeen, '2026-11-25T00:00:00.000Z');
  assert.equal(one.lastSeen, now);
  assert.equal(r.jobs.find((j) => j.id === 'greenhouse:acme:9')!.firstSeen, now);
  assert.deepEqual(r.misses, { 'greenhouse:acme:2': 1 });
});

test('liveness: jobs older than the age limit or stale for a week are dropped', () => {
  const now = '2026-12-09T06:00:00.000Z';
  const r = mergeRuns(
    [job({ id: 'lever:down:1', lastSeen: '2026-11-20T00:00:00.000Z' })],
    {},
    [raw({ id: 'greenhouse:a:1', postedAt: '2026-09-01T00:00:00.000Z' }), raw({ id: 'greenhouse:a:2', postedAt: '2026-11-01T00:00:00.000Z' })],
    { now, okFeeds: new Set(['greenhouse:a']), boardMaxAgeDays: 60 }, // same limit for boards: the old 60-day rule
  );
  assert.deepEqual(r.jobs.map((j) => j.id), ['greenhouse:a:2']);
});

test('an old posting stays while it is on the employer board, but an aggregated copy goes', () => {
  const now = '2026-12-09T06:00:00.000Z';
  const old = '2026-08-01T00:00:00.000Z'; // 130 days
  const r = mergeRuns([], {}, [
    raw({ id: 'lever:a:1', source: 'lever', postedAt: old }),
    raw({ id: 'freehire:x:2', source: 'freehire', postedAt: old }),
    raw({ id: 'ashby:a:3', source: 'ashby', postedAt: '2025-01-01T00:00:00.000Z' }),
  ], { now, okFeeds: new Set() });
  assert.deepEqual(r.jobs.map((j) => j.id), ['lever:a:1']);
});

test('shard splits by bucket, then region, with sha256 and sizes', () => {
  const jobs = [
    job({ id: 'a', country: 'CA', region: 'ON' }),
    job({ id: 'b', country: 'US', region: 'NY' }),
    job({ id: 'c', country: 'US', region: 'CA' }),
    job({ id: 'd', country: null, remote: 'remote' }),
  ];
  const small = shard(jobs, '2026-12-09T06:00:00.000Z');
  assert.deepEqual(small.map((b) => [b.file.name, b.file.count]), [['jobs-ca.json.gz', 1], ['jobs-us.json.gz', 2], ['jobs-remote.json.gz', 1]]);
  const f = small[1];
  assert.equal(f.file.sha256, createHash('sha256').update(f.data).digest('hex'));
  assert.equal(JSON.parse(gunzipSync(f.data).toString()).jobs.length, 2);
  const split = shard(jobs, '2026-12-09T06:00:00.000Z', 100);
  assert.deepEqual(split.map((b) => b.file.name), ['jobs-ca-on.json.gz', 'jobs-us-ca.json.gz', 'jobs-us-ny.json.gz', 'jobs-remote-any.json.gz']);
  assert.deepEqual(split[1].file.regions, ['CA']);
});

test('ca and us split by region above the region threshold, remote only above the max', () => {
  const jobs = [
    job({ id: 'a', country: 'CA', region: 'ON' }),
    job({ id: 'b', country: 'CA', region: 'QC' }),
    job({ id: 'd', country: null, remote: 'remote' }),
  ];
  // Region threshold 100 bytes, max 4.5 MB: ca splits by province, the small remote bucket stays whole.
  const out = shard(jobs, '2026-12-09T06:00:00.000Z', undefined, 100);
  assert.deepEqual(out.map((b) => b.file.name), ['jobs-ca-on.json.gz', 'jobs-ca-qc.json.gz', 'jobs-remote.json.gz']);
  assert.deepEqual(out.map((b) => b.file.regions), [['ON'], ['QC'], null]);
});
