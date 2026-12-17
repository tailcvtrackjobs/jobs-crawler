# jobs-crawler

A nightly crawler for the **Search Jobs & Tailor Resume** Android app. It reads employers' public job-board feeds, keeps the jobs in Canada and the US (and worldwide-remote jobs), normalizes and deduplicates them, and publishes gzipped JSON files to GitHub Pages. The app downloads its region's file once a day.

- Feed: `https://tailcvtrackjobs.github.io/jobs-crawler/manifest.json`
- Format: [docs/SCHEMA.md](docs/SCHEMA.md) (versioned)
- Runs free on GitHub Actions. Nothing is hosted on a personal machine.

## Setup

Requires Node 22 or newer.

```powershell
npm ci
npm test
```

## Running locally

```powershell
npm run crawl
```

The crawl writes into `./out`: `manifest.json`, `jobs-*.json.gz`, `state.json.gz` and a small `index.html`. When `./out/manifest.json` already exists, the run treats it as the previous run, so running twice exercises `firstSeen` and liveness. Otherwise it downloads the previous run from the published site.

Environment variables (all optional):

| Variable | Default | Meaning |
|---|---|---|
| `CRAWL_LIMIT` | all | Crawl only the first N boards (for quick tests) |
| `CRAWL_ATS` | all | Comma list, e.g. `greenhouse,lever` |
| `CRAWL_CONCURRENCY` | `8` | Boards fetched at once |
| `CRAWL_BUDGET_MIN` | `22` | Stop starting new boards after this many minutes. Jobs from skipped boards are kept as-is. |
| `MAX_AGE_DAYS` | `60` | Drop jobs posted (or first seen) longer ago than this. About half of the still-open North American postings are older than 60 days, so raising this roughly doubles the feed. |
| `OUT_DIR` | `out` | Output folder |
| `PUBLISHED_URL` | the Pages URL | Where to download the previous run from |
| `USAJOBS_KEY`, `USAJOBS_EMAIL` | unset | Enable USAJOBS (see below) |
| `USAJOBS_MAX_PAGES` | `20` | 500 jobs per page (the API caps one query at 10,000) |
| `FREEHIRE_API_TOKEN` | unset | Enable freehire.me (API plan key, `fhk_…`). In Actions it is an environment secret of `github-pages`. |
| `FREEHIRE_PER_SLICE` | `500` | Newest jobs read per city and slice (tech, healthcare, management, business: `data/freehire-slices.json`), 100 per request (the API caps `offset + limit` at 10,000) |
| `FREEHIRE_DAYS` | `30` | Only jobs freehire first recorded in the last N days (`open_within_days`) |
| `FREEHIRE_BUDGET_MIN` | `12` | Stop starting new cities after this many minutes of freehire reading (the API allows about 2 requests/second) |
| `BOARD_MAX_AGE_DAYS` | `180` | A job still on its employer's Greenhouse/Lever/Ashby board is kept this long; `MAX_AGE_DAYS` (60) still applies to freehire and USAJOBS copies |

Example of a quick test run in PowerShell:

```powershell
$env:CRAWL_LIMIT = '30'; $env:OUT_DIR = '.cache/out-small'; npm run crawl; Remove-Item Env:CRAWL_LIMIT, Env:OUT_DIR
```

## Growing the company list

`data/companies.json` holds the boards to crawl, as `{ ats, slug, name }`. It was seeded from the app's verified list (242 boards) and is grown by:

```powershell
npm run discover
```

The discover script:

1. Re-checks every known board and drops the ones whose feed answers 404.
2. Reads the company lists in `data/discovery-sources.json`. It first checks each repository's license through the GitHub API and skips it unless the license is permissive (MIT, Apache-2.0, BSD, ISC, CC0, Unlicense, CC-BY-4.0).
3. Takes direct ATS links from those lists as they are. For other listed companies, it tries at most 3 slugs derived from the company's name and homepage domain, on each of the 3 ATSs, and stops at the first hit.
4. Keeps a new board only if its feed answers 200 with at least one job in Canada or the US.

It never enumerates slugs blindly: every probe comes from a company named in a licensed list, and probes are capped (`DISCOVER_MAX_PROBES`, default 15,000). To grow the list further, add more permissively licensed lists to `data/discovery-sources.json`. A GitHub Action runs discovery weekly and commits the result.

Current sources: [poteto/hiring-without-whiteboards](https://github.com/poteto/hiring-without-whiteboards) (MIT) and [j-delaney/easy-application](https://github.com/j-delaney/easy-application) (MIT).

## Sources and terms

Publishing jobs to a public site is redistribution, so the crawler only uses sources whose terms allow it. Every job links back to the original posting, and descriptions are cut to about 1,500 characters.

| Source | Endpoint | Terms / licence | Status |
|---|---|---|---|
| Greenhouse | `boards-api.greenhouse.io/v1/boards/{slug}/jobs?content=true` | Public Job Board API that each employer publishes so their jobs can be shown on other sites. No key. | **Used** |
| Lever | `api.lever.co/v0/postings/{slug}?mode=json` | Public Postings API, documented for showing an employer's postings elsewhere. No key. | **Used** |
| Ashby | `api.ashbyhq.com/posting-api/job-board/{slug}` | Public Job Postings API, documented for the same use. No key. | **Used** |
| USAJOBS | `data.usajobs.gov/api/search` | [Terms of service](https://developer.usajobs.gov/guides/terms-of-service): public data may be copied, published and redistributed without prior approval. Attribution is requested: name USAJOBS as the source, link to the official announcement, and say the copy is unofficial. `manifest.json` carries this text in `sources[].attribution`. | **Optional**: runs only when the key secrets are set |
| freehire.me | `freehire.me/api/v1/data/jobs/search` | [Data licence for API plans](https://freehire.me/terms#data-licence): with an API plan, postings may be stored and shown in our own product; raw data may not be resold or redistributed as a dataset or feed for other services. The `/data` endpoint returns the employer's original link. | **Optional**: runs only when `FREEHIRE_API_TOKEN` is set |
| SmartRecruiters | `api.smartrecruiters.com/v1/companies/{id}/postings` | Public, but documented for building an employer's own career site. No terms found that allow third-party republishing. | Not used |
| Workable | `apply.workable.com/api/v1/widget/accounts/{sub}` | The widget endpoint isn't documented for third parties, and no terms were found. | Not used |
| Canada Job Bank open data | open.canada.ca | Open Government Licence – Canada, which allows republishing with attribution. But it is a monthly historical CSV with no apply links, so it is useless for a daily live feed. | Not used (revisit if a live feed appears) |

### freehire.me

The cities are in `data/freehire-cities.json`: first every US and Canadian city with more than 1 million people (city proper; US Census 2024 estimates, Canada 2021 Census), then tech and healthcare hubs. The list is read in order, so the biggest cities come first if the time budget runs out. freehire has no population filter, so the list is kept by hand. The queries per city are the slices in `data/freehire-slices.json` (tech, healthcare, people managers, project/product/business roles); each slice has its own 10,000-row window, so one big category cannot push the others out. Edit it to add or drop cities.

For each city the crawler calls `GET /api/v1/data/jobs/search?cities=<name>&sort=created_at&order=desc&<slice filters>&open_within_days=30&limit=100&offset=…` with `Authorization: Bearer $FREEHIRE_API_TOKEN`, raising `offset` by 100 until it has `FREEHIRE_PER_SLICE` jobs per slice or the results run out. Requests to freehire are spaced 550 ms apart (about 1.8 a second): requests that carry `offset` are limited to 2 a second per IP, whatever the plan. A run makes about 160 requests.

- Each city is its own feed (`freehire:<city>`), so liveness works as for a board: a job that leaves the city's newest-N window or closes is dropped on its 2nd miss.
- A response with `meta.ignored_params` is refused. freehire ignores unknown parameters, so a typo would otherwise return the whole catalogue.
- Same-named cities elsewhere (Ottawa IL, San Diego ES) are dropped by the posting's `countries` and parsed state.
- In dedup an employer's own ATS copy wins over the freehire copy (rank: ATS < USAJOBS < freehire).

Never used: HTML scraping of job boards (Indeed, LinkedIn, Glassdoor and similar) or of Workday and iCIMS pages.

## Rules

- **Politeness.** User-Agent `TailCVJobsCrawler/1.0 (+https://tailcvtrackjobs.github.io)`. 8 requests at a time, at least 150 ms between requests to the same host, a 20 s timeout, and up to 3 retries with exponential backoff on 429, 5xx and network errors (honouring `Retry-After`). A 404 or other 4xx is not retried.
- **Isolation.** A failing board is logged and skipped. It never fails the run, and its jobs from the previous run are kept.
- **Normalization.** One schema (see [docs/SCHEMA.md](docs/SCHEMA.md)). HTML is turned into plain text by `src/html.ts`, a port of the app's `src/core/jobs/html.ts`. Locations are parsed into city, province/state and ISO country, including strings like "Remote - Canada", "US-Remote" and "Toronto, ON, CA".
- **Dedup.** Jobs are merged first by canonical URL (https, no `www`, no tracking parameters, no fragment), then by a hash of normalized company + title + city. The direct ATS copy wins.
- **Liveness.** State comes from the previous published run (`state.json.gz` holds miss counts). `firstSeen` is preserved. A job missing from a feed that answered is dropped on its 2nd miss. A job whose feed keeps failing is dropped after 7 days. Anything posted or first seen more than 60 days ago is dropped.
- **Output.** `jobs-ca.json.gz`, `jobs-us.json.gz` and `jobs-remote.json.gz`. A Canadian or US bucket over 1.5 MB gzipped is split by province or state (`jobs-ca-on.json.gz`, `jobs-us-ny.json.gz`) so the app reads only its region; the remote bucket is split by country only above 4.5 MB, and a region still over 4.5 MB is split into numbered parts. `manifest.json` lists each file with its count, size and sha256.

## GitHub Actions

- `.github/workflows/crawl.yml` runs nightly at 06:00 UTC and on demand: install, test, crawl, then publish `out/` with `actions/upload-pages-artifact` and `actions/deploy-pages`. The job has a 30-minute timeout, and the crawl stops starting new boards after 20 minutes.
- `.github/workflows/discover.yml` runs weekly (Sunday 03:00 UTC) and on demand. It refreshes `data/companies.json` and commits it.

## Project layout

```
src/crawl.ts            entry point
src/http.ts             polite fetch, retries, concurrency pool
src/html.ts             HTML → text (port of the app's)
src/location.ts         location parsing
src/normalize.ts        canonical URL, title normalization, job builder, NA filter
src/dedupe.ts           duplicate merging
src/state.ts            firstSeen / liveness across runs
src/output.ts           sharding, gzip, sha256
src/sources/*.ts        one mapper per source
data/freehire-cities.json  cities read from freehire.me
data/freehire-slices.json  query slices per city (tech, healthcare, management, business)
scripts/discover.ts     grows data/companies.json
test/                   node:test tests with synthetic fixtures
```

## Contact

tailcvtrackjobs＠gmail.com — the crawler's User-Agent links to https://tailcvtrackjobs.github.io.
