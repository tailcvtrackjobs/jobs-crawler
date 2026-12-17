// Nightly crawl: fetch every board, normalize, keep North American jobs, merge with the previous
// run (firstSeen, liveness), dedupe, shard and write ./out (or OUT_DIR).
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { getJson, mapPool, USER_AGENT } from './http.ts';
import { isNorthAmerican } from './normalize.ts';
import { dedupe } from './dedupe.ts';
import { mergeRuns, type Misses } from './state.ts';
import { bucketOf, shard, type ShardFile } from './output.ts';
import { fetchGreenhouse } from './sources/greenhouse.ts';
import { fetchLever } from './sources/lever.ts';
import { fetchAshby } from './sources/ashby.ts';
import { fetchUsaJobs } from './sources/usajobs.ts';
import { fetchFreehireCity, freehireFeed, type FreehireCity, type FreehireSlice } from './sources/freehire.ts';
import { SCHEMA_VERSION, type CompanyBoard, type Job, type RawJob } from './types.ts';
import { SOURCES } from './sources/info.ts';

const env = process.env;
const OUT = env.OUT_DIR ?? 'out';
const PUBLISHED = (env.PUBLISHED_URL ?? 'https://tailcvtrackjobs.github.io/jobs-crawler').replace(/\/$/, '');
const CONCURRENCY = Number(env.CRAWL_CONCURRENCY ?? 8);
const LIMIT = env.CRAWL_LIMIT ? Number(env.CRAWL_LIMIT) : Infinity;
const BUDGET_MS = Number(env.CRAWL_BUDGET_MIN ?? 22) * 60_000;

const FETCHERS = { greenhouse: fetchGreenhouse, lever: fetchLever, ashby: fetchAshby };

type Manifest = { files: ShardFile[]; stateFile?: string };

/** Previous run: the local OUT_DIR when it has a manifest (local runs), else the published site. */
async function loadPrevious(): Promise<{ jobs: Job[]; misses: Misses; from: string }> {
  const local = existsSync(join(OUT, 'manifest.json'));
  const from = local ? OUT : PUBLISHED;
  const read = async (name: string): Promise<Buffer | null> => {
    if (local) return existsSync(join(OUT, name)) ? readFile(join(OUT, name)) : null;
    const res = await fetch(`${PUBLISHED}/${name}`, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(60_000) });
    return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
  };
  try {
    const m = await read('manifest.json');
    if (!m) return { jobs: [], misses: {}, from: 'none' };
    const manifest = JSON.parse(m.toString()) as Manifest;
    const jobs: Job[] = [];
    for (const f of manifest.files) {
      const buf = await read(f.name);
      if (buf) jobs.push(...(JSON.parse(gunzipSync(buf).toString()).jobs as Job[]));
    }
    const st = manifest.stateFile ? await read(manifest.stateFile) : null;
    const misses = st ? (JSON.parse(gunzipSync(st).toString()).misses as Misses) : {};
    return { jobs, misses, from };
  } catch (e) {
    console.warn(`previous run unreadable (${String(e)}); starting fresh`);
    return { jobs: [], misses: {}, from: 'none' };
  }
}

async function main() {
  const started = Date.now();
  const now = new Date().toISOString();
  const boards = (JSON.parse(await readFile('data/companies.json', 'utf8')) as CompanyBoard[])
    .filter((b) => !env.CRAWL_ATS || env.CRAWL_ATS.split(',').includes(b.ats))
    .slice(0, LIMIT);
  const prev = await loadPrevious();
  console.log(`previous: ${prev.jobs.length} jobs from ${prev.from}; crawling ${boards.length} boards`);

  const okFeeds = new Set<string>();
  const raw: RawJob[] = [];
  const stats = { ok: 0, empty: 0, failed: 0, skipped: 0, fetched: 0 };
  await mapPool(boards, CONCURRENCY, async (b) => {
    if (Date.now() - started > BUDGET_MS) return void stats.skipped++;
    try {
      const jobs = await FETCHERS[b.ats](b);
      okFeeds.add(`${b.ats}:${b.slug}`);
      stats.fetched += jobs.length;
      jobs.length ? stats.ok++ : stats.empty++;
      raw.push(...jobs.filter(isNorthAmerican));
    } catch (e) {
      stats.failed++;
      console.warn(`  ${b.ats}:${b.slug} failed: ${(e as Error).message}`);
    }
  });

  if (env.USAJOBS_KEY && env.USAJOBS_EMAIL) {
    try {
      const jobs = await fetchUsaJobs(env.USAJOBS_KEY, env.USAJOBS_EMAIL, Number(env.USAJOBS_MAX_PAGES ?? 20));
      okFeeds.add('usajobs');
      stats.fetched += jobs.length;
      raw.push(...jobs.filter(isNorthAmerican));
      console.log(`usajobs: ${jobs.length} jobs`);
    } catch (e) {
      console.warn(`usajobs failed: ${(e as Error).message}`);
    }
  } else console.log('usajobs: skipped (USAJOBS_KEY / USAJOBS_EMAIL not set)');

  if (env.FREEHIRE_API_TOKEN) {
    const { cities } = JSON.parse(await readFile('data/freehire-cities.json', 'utf8')) as { cities: FreehireCity[] };
    const { slices } = JSON.parse(await readFile('data/freehire-slices.json', 'utf8')) as { slices: FreehireSlice[] };
    const perSlice = Number(env.FREEHIRE_PER_SLICE ?? 500);
    const days = Number(env.FREEHIRE_DAYS ?? 30);
    // The API allows ~2 requests/second, so this is the slow part of the run: stop starting
    // cities after the budget. A skipped city is not an answering feed, so its jobs from the
    // previous run are kept (up to 7 days) instead of counted as missing.
    const freehireDeadline = Date.now() + Number(env.FREEHIRE_BUDGET_MIN ?? 12) * 60_000;
    let total = 0;
    let skipped = 0;
    await mapPool(cities, 2, async (c) => {
      if (Date.now() > freehireDeadline) return void skipped++;
      try {
        const jobs = await fetchFreehireCity(env.FREEHIRE_API_TOKEN!, c, slices, perSlice, days);
        okFeeds.add(freehireFeed(c));
        total += jobs.length;
        raw.push(...jobs.filter(isNorthAmerican));
        console.log(`  freehire ${c.name}: ${jobs.length} jobs`);
      } catch (e) {
        console.warn(`  freehire ${c.name} failed: ${(e as Error).message}`);
      }
    });
    stats.fetched += total;
    console.log(`freehire: ${total} jobs from ${cities.length - skipped} of ${cities.length} cities (${slices.length} slices each)${skipped ? `, ${skipped} skipped: over the ${env.FREEHIRE_BUDGET_MIN ?? 12} min budget` : ''}`);
  } else console.log('freehire: skipped (FREEHIRE_API_TOKEN not set)');

  console.log(`north american this run: ${raw.length} of ${stats.fetched} fetched (boards, USAJOBS and freehire)`);
  const merged = mergeRuns(prev.jobs, prev.misses, raw, { now, okFeeds, maxAgeDays: Number(env.MAX_AGE_DAYS ?? 60), boardMaxAgeDays: Number(env.BOARD_MAX_AGE_DAYS ?? 180) });
  const jobs = dedupe(merged.jobs);
  const built = shard(jobs, now);

  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  for (const b of built) await writeFile(join(OUT, b.file.name), b.data);
  const liveIds = new Set(jobs.map((j) => j.id));
  const misses = Object.fromEntries(Object.entries(merged.misses).filter(([id]) => liveIds.has(id)));
  await writeFile(join(OUT, 'state.json.gz'), gzipSync(JSON.stringify({ misses })));

  const counts = { total: jobs.length, ca: 0, us: 0, remote: 0 };
  for (const j of jobs) counts[bucketOf(j) as 'ca' | 'us' | 'remote']++;
  const manifest = {
    schemaVersion: SCHEMA_VERSION,
    version: now.replace(/[-:]/g, '').replace(/\..*/, ''),
    generatedAt: now,
    counts,
    files: built.map((b) => b.file),
    stateFile: 'state.json.gz',
    sources: SOURCES.filter((s) =>
      s.id === 'usajobs' ? okFeeds.has('usajobs') : s.id === 'freehire' ? [...okFeeds].some((f) => f.startsWith('freehire:')) : true),
    run: { boards: boards.length, ...stats, durationSec: Math.round((Date.now() - started) / 1000) },
  };
  await writeFile(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
  await writeFile(join(OUT, 'index.html'), INDEX_HTML);
  console.log(JSON.stringify({ counts, run: manifest.run, files: built.map((b) => `${b.file.name} ${b.file.count} jobs ${(b.file.bytes / 1e6).toFixed(2)} MB`) }, null, 2));
}

const INDEX_HTML = `<!doctype html><meta charset="utf-8"><title>TailCV jobs feed</title>
<p>Static job feed for the <em>Search Jobs &amp; Tailor Resume</em> app. Start at <a href="manifest.json">manifest.json</a>.</p>
<p>Postings come from employers' public Greenhouse, Lever and Ashby job boards and, when enabled, from USAJOBS
(an unofficial copy, not endorsed by OPM) and the freehire.me API. Each job links to its original posting. Contact: tailcvtrackjobs at gmail.com.</p>`;

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
