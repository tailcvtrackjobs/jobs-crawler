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

test('freehire slices: one query per slice and page, deduped across slices, ignored params refused', async () => {
  const { fetchFreehireCity, pageQuery, MAX_WINDOW } = await import('../src/sources/freehire.ts');
  type Slice = import('../src/sources/freehire.ts').FreehireSlice;
  const city = { name: 'Fort Worth', country: 'US' as const, region: 'TX' };
  const slices: Slice[] = [
    { name: 'tech', params: { category: 'backend,devops' } },
    { name: 'management', params: { role_type: 'people_manager' } },
  ];
  const q = new URLSearchParams(pageQuery(city, slices[0], 30, 200, 100));
  assert.deepEqual(
    [q.get('cities'), q.get('category'), q.get('open_within_days'), q.get('offset'), q.get('limit'), q.get('sort'), q.get('order')],
    ['Fort Worth', 'backend,devops', '30', '200', '100', 'created_at', 'desc'],
  );
  const job = (slug: string) => ({ public_slug: slug, title: 'T ' + slug, company: 'Acme', url: `https://x.example/${slug}`, countries: ['US'], location: 'Fort Worth, TX' });
  const seen: string[] = [];
  const get = async (query: string) => {
    const p = new URLSearchParams(query);
    seen.push(`${p.get('category') ?? p.get('role_type')}@${p.get('offset')}`);
    // "shared" is in both slices; each slice has 150 rows in total, so page 2 is short and ends it.
    const first = p.get('offset') === '0';
    const own = p.get('category') ? 'tech' : 'mgr';
    const rows = first ? [job('shared'), ...Array.from({ length: 99 }, (_, i) => job(`${own}-${i}`))] : Array.from({ length: 50 }, (_, i) => job(`${own}-p2-${i}`));
    return { data: rows, meta: { total: 150 } };
  };
  const jobs = await fetchFreehireCity('t', city, slices, 1000, 30, get);
  assert.deepEqual(seen, ['backend,devops@0', 'backend,devops@100', 'people_manager@0', 'people_manager@100']);
  assert.equal(jobs.length, 1 + 99 + 50 + 99 + 50, 'the shared posting is kept once');
  assert.equal(new Set(jobs.map((j) => j.id)).size, jobs.length);

  const bad = async () => ({ data: [], meta: { ignored_params: [{ param: 'categroy' }] } });
  await assert.rejects(fetchFreehireCity('t', city, slices, 100, 30, bad), /ignored.*slice tech/);
  let n = 0;
  const deep = async () => (n++, { data: Array.from({ length: 100 }, (_, i) => job(`d${n}-${i}`)), meta: { total: 99_999 } });
  await fetchFreehireCity('t', city, [slices[0]], 50_000, 30, deep);
  assert.equal(n, MAX_WINDOW / 100, 'never asks past the 10,000-row window');
});
