// USAJOBS Search API (https://developer.usajobs.gov). Optional: runs only when USAJOBS_KEY and
// USAJOBS_EMAIL are set. Public data, republishing allowed; attribution: "Source: USAJOBS".
import { getJson } from '../http.ts';
import { clip, makeJob, toIso } from '../normalize.ts';
import { htmlToText } from '../html.ts';
import type { RawJob } from '../types.ts';

type Descriptor = {
  PositionID?: string; PositionTitle: string; PositionURI: string; PositionLocationDisplay?: string;
  PositionLocation?: { CityName?: string; CountrySubDivisionCode?: string; CountryCode?: string }[];
  OrganizationName?: string; DepartmentName?: string; PublicationStartDate?: string;
  JobCategory?: { Name?: string }[]; QualificationSummary?: string;
  PositionRemuneration?: unknown; UserArea?: { Details?: { JobSummary?: string; RemoteIndicator?: boolean; TeleworkEligible?: boolean } };
};
type Item = { MatchedObjectId: string; MatchedObjectDescriptor: Descriptor };
export type UsaJobsPage = { SearchResult?: { SearchResultCountAll?: number; SearchResultItems?: Item[] } };

export function mapUsaJobs(page: UsaJobsPage): RawJob[] {
  return (page.SearchResult?.SearchResultItems ?? []).map(({ MatchedObjectId, MatchedObjectDescriptor: d }) => {
    const first = d.PositionLocation?.[0];
    const many = (d.PositionLocation?.length ?? 0) > 1;
    const location = !many && first?.CityName ? first.CityName : d.PositionLocationDisplay ?? first?.CityName ?? '';
    const remote = d.UserArea?.Details?.RemoteIndicator ? 'remote' : d.UserArea?.Details?.TeleworkEligible ? 'hybrid' : 'onsite';
    return makeJob({
      id: `usajobs::${MatchedObjectId}`,
      source: 'usajobs',
      company: d.OrganizationName || d.DepartmentName || 'U.S. Federal Government',
      title: d.PositionTitle,
      location,
      url: d.PositionURI,
      description: clip(htmlToText(d.UserArea?.Details?.JobSummary || d.QualificationSummary || '')),
      postedAt: toIso(d.PublicationStartDate),
      tags: [d.DepartmentName, ...(d.JobCategory ?? []).map((c) => c.Name), 'usajobs'],
      remote,
      countryHint: 'US',
    });
  });
}

/** All current postings, up to `maxPages` × 500 (the API caps one query at 10,000 rows). */
export async function fetchUsaJobs(key: string, email: string, maxPages = 20): Promise<RawJob[]> {
  const headers = { Host: 'data.usajobs.gov', 'User-Agent': email, 'Authorization-Key': key };
  const out: RawJob[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const data = await getJson<UsaJobsPage>(
      `https://data.usajobs.gov/api/search?ResultsPerPage=500&Page=${page}&WhoMayApply=public`,
      { headers, hostGapMs: 1000, timeoutMs: 60_000 },
    );
    const jobs = mapUsaJobs(data);
    out.push(...jobs);
    if (jobs.length < 500) break;
  }
  return out;
}
