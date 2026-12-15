# Jobs feed schema — version 1

The crawler publishes static files to GitHub Pages:

```
https://tailcvtrackjobs.github.io/jobs-crawler/manifest.json
https://tailcvtrackjobs.github.io/jobs-crawler/<file name from the manifest>
```

`schemaVersion` is an integer. Adding fields keeps the version; renaming, removing or changing the meaning of a field raises it. Clients should ignore unknown fields and refuse a `schemaVersion` they don't know.

## How the app should read it

1. Download `manifest.json` (small, not gzipped) at most once a day. If `version` equals the one you already hold, stop.
2. Pick the files you need from `files`:
   - Someone in Canada: every file with `bucket: "ca"`, plus `remote`.
   - Someone in the US: `bucket: "us"`, plus `remote`. When the US bucket is split by state, take the files whose `regions` contains the user's state (and `OTHER`, which holds jobs with no state).
   - `regions: null` means the file holds the whole bucket.
3. Download each file. Check `sha256` (hex SHA-256 of the gzipped bytes) and gunzip it.
4. Never hard-code file names. Read them from the manifest: a bucket can be split further at any time.

## manifest.json

```jsonc
{
  "schemaVersion": 1,
  "version": "20261209T060312",          // changes every run
  "generatedAt": "2026-12-09T06:03:12.345Z",
  "counts": { "total": 21000, "ca": 1500, "us": 17000, "remote": 2500 },
  "files": [
    {
      "name": "jobs-ca.json.gz",
      "bucket": "ca",                       // "ca" | "us" | "remote"
      "regions": null,                      // or ["ON"], ["NY"], ["OTHER"]; remote shards use ["CA"], ["US"], ["ANY"]
      "count": 1500,
      "bytes": 512345,                      // gzipped size
      "sha256": "…"
    }
  ],
  "stateFile": "state.json.gz",             // crawler-internal; the app can ignore it
  "sources": [
    { "id": "usajobs", "name": "USAJOBS", "terms": "…", "attribution": "Source: USAJOBS …" }
  ],
  "run": { "boards": 242, "ok": 238, "empty": 2, "failed": 2, "skipped": 0, "fetched": 40000, "durationSec": 300 }
}
```

`sources` lists only the sources present in this run. When a source has a non-null `attribution`, the app must show that text on (or next to) each job from that source.

## Job file (`jobs-*.json.gz`)

Gzipped UTF-8 JSON:

```jsonc
{ "schemaVersion": 1, "generatedAt": "…", "bucket": "us", "regions": ["NY"], "jobs": [Job, …] }
```

Jobs are sorted newest first (`postedAt`, falling back to `firstSeen`). Each job is in exactly one file.

## Job

| Field | Type | Notes |
|---|---|---|
| `id` | string | Stable across runs. `"<source>:<board slug>:<posting id>"`, e.g. `greenhouse:stripe:123`; USAJOBS: `usajobs::<control number>`; freehire: `freehire:<city>:<public slug>`. |
| `source` | `"greenhouse" \| "lever" \| "ashby" \| "usajobs" \| "freehire"` | Where the copy came from. |
| `company` | string | Employer name (for USAJOBS: the agency). |
| `title` | string | As posted, whitespace collapsed. |
| `titleNorm` | string | Lowercase, no accents or punctuation, parentheses removed, `sr`→`senior`, `jr`→`junior`, `ii`→`2`, … For matching and search. |
| `location` | string | The original location text, possibly `""`. |
| `city` | string \| null | Title-cased, accent-free (`Montreal`). |
| `region` | string \| null | Province or state code: `ON`, `QC`, `BC`, `NY`, `CA` (California), `DC`, … |
| `country` | string \| null | ISO 3166-1 alpha-2: `CA` or `US`. `null` only for remote jobs with no stated country (open worldwide or unspecified). |
| `remote` | `"remote" \| "hybrid" \| "onsite" \| null` | From the ATS's structured field when it has one, else from the location text. `null` = not stated. |
| `description` | string | Plain text (HTML stripped, entities decoded, `- ` bullets, blank-line paragraphs), at most ~1500 characters; ends with `…` when cut. |
| `url` | string | The posting / apply page on the employer's ATS (USAJOBS: the official announcement). Always open this to apply. |
| `postedAt` | string \| null | ISO 8601 UTC. When the source gives a publish date (Greenhouse falls back to its last-updated time). |
| `firstSeen` | string | ISO 8601 UTC. First run that saw this job. |
| `lastSeen` | string | ISO 8601 UTC. Last run whose feed listed it. |
| `tags` | string[] | Lowercase, de-duplicated: department, team, employment type (`full-time`, `fulltime`, …), USAJOBS job categories and `usajobs`. |

## Which jobs are included

- Jobs located in Canada or the US, and remote jobs that name no country.
- Buckets: `remote` holds every job with `remote: "remote"`. Other jobs go to `ca` or `us` by `country`.
- Duplicates are merged: first by canonical URL (tracking parameters removed), then by normalized company + title + city. The employer's own ATS copy is kept.
- Liveness: a job missing from its feed in 2 consecutive runs is removed. A job whose feed is failing is kept for up to 7 days. Jobs posted (or first seen) more than 60 days ago are removed.

## Changelog

- **1** (2026-12): first version.
- **1** (2026-12-14): added source `freehire` (an added value, so the version is unchanged). Its `tags` can also hold category, seniority and up to 8 skill slugs.
