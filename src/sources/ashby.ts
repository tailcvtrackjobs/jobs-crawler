import { getJson } from '../http.ts';
import { clip, descriptionFromHtml, makeJob, toIso } from '../normalize.ts';
import type { CompanyBoard, RawJob } from '../types.ts';
import { workplace } from './lever.ts';

type AshbyJob = {
  id: string; title: string; location?: string; secondaryLocations?: { location?: string }[];
  department?: string; team?: string; employmentType?: string; publishedAt?: string; isListed?: boolean;
  isRemote?: boolean; workplaceType?: string; jobUrl: string; applyUrl?: string;
  descriptionHtml?: string; descriptionPlain?: string;
  address?: { postalAddress?: { addressLocality?: string; addressRegion?: string; addressCountry?: string } };
};

export const ashbyUrl = (slug: string) => `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`;

export function mapAshby(data: { jobs?: AshbyJob[] }, board: CompanyBoard): RawJob[] {
  return (data.jobs ?? [])
    .filter((j) => j.isListed !== false)
    .map((j) => {
      const pa = j.address?.postalAddress;
      const structured = [pa?.addressLocality, pa?.addressRegion, pa?.addressCountry].filter(Boolean).join(', ');
      const location = j.location && /,/.test(j.location) ? j.location : structured || j.location || '';
      return makeJob({
        id: `ashby:${board.slug}:${j.id}`,
        source: 'ashby',
        company: board.name,
        title: j.title,
        location,
        url: j.jobUrl,
        description: j.descriptionPlain ? clip(j.descriptionPlain.trim()) : descriptionFromHtml(j.descriptionHtml),
        postedAt: toIso(j.publishedAt),
        tags: [j.department, j.team, j.employmentType],
        remote: workplace(j.workplaceType) ?? (j.isRemote ? 'remote' : undefined),
        countryHint: pa?.addressCountry,
      });
    });
}

export const fetchAshby = async (b: CompanyBoard) => mapAshby(await getJson(ashbyUrl(b.slug)), b);
