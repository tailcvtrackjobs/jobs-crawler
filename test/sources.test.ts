import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mapGreenhouse } from '../src/sources/greenhouse.ts';
import { mapLever } from '../src/sources/lever.ts';
import { mapAshby } from '../src/sources/ashby.ts';
import { mapUsaJobs } from '../src/sources/usajobs.ts';
import { isNorthAmerican } from '../src/normalize.ts';

const fx = (n: string) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url), 'utf8'));

test('greenhouse mapper', () => {
  const jobs = mapGreenhouse(fx('greenhouse'), { ats: 'greenhouse', slug: 'acme', name: 'Acme' });
  assert.equal(jobs.length, 3);
  const [a, b, c] = jobs;
  assert.equal(a.id, 'greenhouse:acme:101');
  assert.equal(a.company, 'Acme');
  assert.equal(a.titleNorm, 'senior software engineer');
  assert.deepEqual([a.city, a.region, a.country, a.remote], ['Toronto', 'ON', 'CA', null]);
  assert.equal(a.description, 'Build & ship APIs.\n\n- Go');
  assert.equal(a.postedAt, '2026-11-20T15:00:00.000Z');
  assert.deepEqual(a.tags, ['engineering']);
  assert.deepEqual([b.country, b.remote], ['US', 'remote']);
  assert.equal(c.country, 'GB');
  assert.deepEqual(jobs.map(isNorthAmerican), [true, true, false]);
});

test('lever mapper', () => {
  const [a, b] = mapLever(fx('lever'), { ats: 'lever', slug: 'beta', name: 'Beta' });
  assert.equal(a.id, 'lever:beta:aaa-1');
  assert.deepEqual([a.city, a.region, a.country, a.remote], ['Vancouver', 'BC', 'CA', 'hybrid']);
  assert.equal(a.description, 'Analyze things.');
  assert.equal(a.url, 'https://jobs.lever.co/beta/aaa-1');
  assert.deepEqual(a.tags, ['data', 'analytics', 'full-time']);
  assert.deepEqual([b.remote, b.country, b.description], ['remote', null, 'Help customers']);
  assert.equal(isNorthAmerican(b), true);
});

test('ashby mapper skips unlisted jobs and uses structured address', () => {
  const jobs = mapAshby(fx('ashby'), { ats: 'ashby', slug: 'gamma', name: 'Gamma' });
  assert.deepEqual(jobs.map((j) => j.id), ['ashby:gamma:x1', 'ashby:gamma:x3']);
  const [a, b] = jobs;
  assert.deepEqual([a.city, a.region, a.country, a.remote], ['New York', 'NY', 'US', 'onsite']);
  assert.deepEqual([b.country, b.remote, b.description], ['CA', 'remote', 'Train models']);
});

test('usajobs mapper', () => {
  const [a] = mapUsaJobs(fx('usajobs'));
  assert.equal(a.id, 'usajobs::812345');
  assert.equal(a.company, 'Veterans Health Administration');
  assert.deepEqual([a.city, a.region, a.country, a.remote], ['Denver', 'CO', 'US', 'hybrid']);
  assert.equal(a.description, 'Support systems.');
  assert.ok(a.tags.includes('usajobs'));
});

test('freehire mapper', async () => {
  const { mapFreehire, freehireFeed } = await import('../src/sources/freehire.ts');
  const city = { name: 'Fort Worth', country: 'US' as const, region: 'TX' };
  const jobs = mapFreehire(fx('freehire'), city);
  assert.equal(freehireFeed({ name: 'Montréal', country: 'CA', region: 'QC' }), 'freehire:montreal');
  assert.equal(jobs.length, 2, 'drops the Australian and the Arkansas Fort Worth');
  const [a, b] = jobs;
  assert.equal(a.id, 'freehire:fort-worth:backend-engineer-acme-a1');
  assert.equal(a.source, 'freehire');
  assert.equal(a.url, 'https://boards.greenhouse.io/acme/jobs/1?gh_src=freehire');
  assert.equal(a.titleNorm, 'senior backend engineer');
  assert.deepEqual([a.city, a.region, a.country, a.remote], ['Fort Worth', 'TX', 'US', 'hybrid']);
  assert.equal(a.description, 'Build APIs.');
  assert.equal(a.postedAt, '2026-12-12T10:00:00.000Z');
  assert.deepEqual(a.tags, ['engineering', 'full_time', 'go', 'postgresql']);
  assert.equal(b.url, 'https://freehire.me/api/v1/go/nurse-texas-health-b2?src=web', 'falls back to apply_url');
  assert.equal(b.postedAt, '2026-12-13T08:00:00.000Z', 'falls back to created_at');
  assert.deepEqual([b.city, b.region, b.country], ['Fort Worth', 'TX', 'US']);
  assert.ok(jobs.every(isNorthAmerican));
});
