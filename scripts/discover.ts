// Grow data/companies.json from public, permissively licensed company lists.
//
// 1. Re-check every known board; drop the ones that answer 404 (board removed).
// 2. Read each list in data/discovery-sources.json after checking its license via the GitHub API.
// 3. Take direct ATS links (boards.greenhouse.io/x, jobs.lever.co/x, jobs.ashbyhq.com/x) as-is,
//    and derive at most 3 slugs per listed company from its name and homepage domain.
// 4. Keep a new board only if its feed answers 200 with at least one job in Canada or the US.
// It never enumerates slugs blindly: every probe comes from a company named in a list.
import { readFile, writeFile } from 'node:fs/promises';
import { getJson, HttpError, mapPool, USER_AGENT } from '../src/http.ts';
import { isNorthAmerican } from '../src/normalize.ts';
import { mapGreenhouse } from '../src/sources/greenhouse.ts';
import { leverUrl, mapLever } from '../src/sources/lever.ts';
import { ashbyUrl, mapAshby } from '../src/sources/ashby.ts';
import type { Ats, CompanyBoard, RawJob } from '../src/types.ts';

const MAX_PROBES = Number(process.env.DISCOVER_MAX_PROBES ?? 15000);
const GH_TOKEN = process.env.GITHUB_TOKEN;

type Candidate = { name: string; slugs: string[]; ats?: Ats };

const probeUrl: Record<Ats, (s: string) => string> = {
  greenhouse: (s) => `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(s)}/jobs`,
  lever: leverUrl,
  ashby: ashbyUrl,
};
const mapper: Record<Ats, (d: never, b: CompanyBoard) => RawJob[]> = {
  greenhouse: mapGreenhouse as never, lever: mapLever as never, ashby: mapAshby as never,
};

type Probe = 'na' | 'none' | 'gone' | 'error' | 'other-company';

const words = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
/** Loose name match: some 3+ letter word of one name starts a word of the other, or the squashed names overlap. */
export function sameCompany(a: string, b: string): boolean {
  const sa = words(a).join(''), sb = words(b).join('');
  if (sa && sb && (sa.includes(sb) || sb.includes(sa))) return true;
  const wb = words(b);
  return words(a).some((w) => wb.some((x) => x.startsWith(w) || w.startsWith(x)));
}

/** Greenhouse boards carry the employer's own name; reject a slug that belongs to someone else. */
async function greenhouseName(slug: string): Promise<string | null> {
  try {
    const meta = await getJson<{ name?: string }>(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}`, { retries: 1 });
    return meta.name ?? null;
  } catch {
    return null;
  }
}
let probes = 0;

async function probe(b: CompanyBoard): Promise<Probe> {
  probes++;
  try {
    const jobs = mapper[b.ats](await getJson(probeUrl[b.ats](b.slug), { retries: 1, timeoutMs: 15_000 }), b);
    if (!jobs.some(isNorthAmerican)) return 'none';
    if (b.ats === 'greenhouse') {
      const real = await greenhouseName(b.slug);
      if (real && !sameCompany(real, b.name) && !sameCompany(real, b.slug)) return 'other-company';
    }
    return 'na';
  } catch (e) {
    return e instanceof HttpError && (e.status === 404 || e.status === 400) ? 'gone' : 'error';
  }
}

async function gh(path: string) {
  const headers: Record<string, string> = { 'User-Agent': USER_AGENT, Accept: 'application/vnd.github+json' };
  if (GH_TOKEN) headers.Authorization = `Bearer ${GH_TOKEN}`;
  const res = await fetch(`https://api.github.com${path}`, { headers });
  if (!res.ok) throw new Error(`GitHub ${res.status} for ${path}`);
  return res.json() as Promise<{ license?: { spdx_id?: string }; default_branch?: string }>;
}

const ATS_LINK = /(?:boards|job-boards)\.greenhouse\.io\/(?:embed\/job_board\?for=)?([a-z0-9_-]+)|jobs\.lever\.co\/([a-z0-9_.-]+)|jobs\.ashbyhq\.com\/([a-z0-9_.%-]+)/gi;
const ENTRY = /^\s*(?:[-*]|\|)\s*\[([^\]]{2,60})\]\((https?:\/\/[^)\s]+)\)/;
const SKIP_HOSTS = /(github\.com|twitter\.com|x\.com|linkedin\.com|medium\.com|youtube\.com|wikipedia\.org|angel\.co|wellfound\.com)/i;

/** Slug guesses for one named company: "Foo Bar" + foobar.io → foobar, foo-bar. At most 3. */
export function slugsFor(name: string, homepage?: string): string[] {
  const base = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\(.*?\)/g, '').replace(/&/g, 'and').trim();
  const out = [base.replace(/[^a-z0-9]/g, ''), base.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')];
  if (homepage) {
    try {
      const host = new URL(homepage).hostname.replace(/^www\./, '').split('.');
      if (host.length >= 2) out.push(host[host.length - 2]);
    } catch { /* not a URL */ }
  }
  return [...new Set(out.filter((s) => s.length >= 2 && s.length <= 40))].slice(0, 3);
}

export function extractCandidates(markdown: string): Candidate[] {
  const out: Candidate[] = [];
  for (const line of markdown.split('\n')) {
    for (const m of line.matchAll(ATS_LINK)) {
      const [ats, slug] = m[1] ? ['greenhouse', m[1]] : m[2] ? ['lever', m[2]] : ['ashby', decodeURIComponent(m[3])];
      const label = line.match(/\[([^\]]+)\]/)?.[1] ?? slug;
      out.push({ name: label, slugs: [slug.toLowerCase()], ats: ats as Ats });
    }
    const e = line.match(ENTRY);
    if (e && !SKIP_HOSTS.test(e[2]) && !ATS_LINK.test(line)) out.push({ name: e[1].trim(), slugs: slugsFor(e[1], e[2]) });
    ATS_LINK.lastIndex = 0;
  }
  return out;
}

async function main() {
  const known = JSON.parse(await readFile('data/companies.json', 'utf8')) as CompanyBoard[];
  const cfg = JSON.parse(await readFile('data/discovery-sources.json', 'utf8')) as {
    allowedLicenses: string[]; sources: { repo: string; path: string }[];
  };
  const key = (b: { ats: string; slug: string }) => `${b.ats}:${b.slug.toLowerCase()}`;

  // 1. Re-check known boards. Keep on transient errors or zero jobs; drop only when gone.
  const checked = await mapPool(known, 8, async (b) => ({ b, r: await probe(b) }));
  // Known boards are only dropped when gone: a name mismatch there is usually a rebrand.
  const kept = checked.filter((c) => c.r !== 'gone').map((c) => c.b);
  for (const c of checked) if (c.r === 'other-company') console.log(`  note ${c.b.ats}:${c.b.slug} (${c.b.name}): board now has another name`);
  console.log(`known: ${known.length}, gone: ${known.length - kept.length}`);
  const have = new Set(kept.map(key));
  const haveName = new Set(kept.map((b) => b.name.toLowerCase()));

  // 2. Candidates from licensed lists.
  const candidates: Candidate[] = [];
  for (const s of cfg.sources) {
    try {
      const repo = await gh(`/repos/${s.repo}`);
      const lic = repo.license?.spdx_id ?? 'none';
      if (!cfg.allowedLicenses.includes(lic)) {
        console.warn(`skip ${s.repo}: license ${lic} not allowed`);
        continue;
      }
      const res = await fetch(`https://raw.githubusercontent.com/${s.repo}/${repo.default_branch ?? 'HEAD'}/${s.path}`, { headers: { 'User-Agent': USER_AGENT } });
      const found = extractCandidates(await res.text());
      console.log(`${s.repo} (${lic}): ${found.length} candidates`);
      candidates.push(...found);
    } catch (e) {
      console.warn(`skip ${s.repo}: ${(e as Error).message}`);
    }
  }

  // 3. Probe: direct links first, then name-derived slugs; stop at the first hit per company.
  const added: CompanyBoard[] = [];
  const todo = candidates.filter((c) => !haveName.has(c.name.toLowerCase()));
  todo.sort((a, b) => Number(!!b.ats) - Number(!!a.ats));
  const seen = new Set<string>();
  await mapPool(todo, 8, async (c) => {
    const tries: CompanyBoard[] = [];
    for (const slug of c.slugs) for (const ats of c.ats ? [c.ats] : (['greenhouse', 'lever', 'ashby'] as Ats[])) tries.push({ ats, slug, name: c.name });
    for (const b of tries) {
      if (probes >= MAX_PROBES) return;
      if (have.has(key(b))) return;
      if (seen.has(key(b))) continue;
      seen.add(key(b));
      if ((await probe(b)) === 'na') {
        have.add(key(b));
        added.push(b);
        return;
      }
    }
  });

  const all = [...kept, ...added].sort((a, b) => a.slug.localeCompare(b.slug) || a.ats.localeCompare(b.ats));
  await writeFile('data/companies.json', '[\n' + all.map((b) => JSON.stringify(b)).join(',\n') + '\n]\n');
  console.log(`added ${added.length}, total ${all.length}, probes ${probes}`);
}

if (process.argv[1]?.split(String.fromCharCode(92)).join('/').endsWith('scripts/discover.ts')) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
