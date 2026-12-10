import { getJson } from '../http.ts';
import { clip, descriptionFromHtml, makeJob, toIso } from '../normalize.ts';
import type { CompanyBoard, RawJob, Remote } from '../types.ts';

type LeverJob = {
  id: string; text: string; hostedUrl: string; applyUrl?: string; createdAt?: number;
  categories?: { location?: string; team?: string; department?: string; commitment?: string; allLocations?: string[] };
  descriptionPlain?: string; description?: string; workplaceType?: string; country?: string;
};

export const leverUrl = (slug: string) => `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`;

export const workplace = (w: string | undefined | null): Remote | undefined => {
  const t = (w ?? '').toLowerCase().replace(/[^a-z]/g, '');
  return t === 'remote' ? 'remote' : t === 'hybrid' ? 'hybrid' : t === 'onsite' ? 'onsite' : undefined;
};

export function mapLever(data: LeverJob[], board: CompanyBoard): RawJob[] {
  return (Array.isArray(data) ? data : []).map((j) =>
    makeJob({
      id: `lever:${board.slug}:${j.id}`,
      source: 'lever',
      company: board.name,
      title: j.text,
      location: j.categories?.location ?? j.categories?.allLocations?.join('; ') ?? '',
      url: j.hostedUrl,
      description: j.descriptionPlain ? clip(j.descriptionPlain.trim()) : descriptionFromHtml(j.description),
      postedAt: toIso(j.createdAt),
      tags: [j.categories?.department, j.categories?.team, j.categories?.commitment],
      remote: workplace(j.workplaceType),
      countryHint: j.country,
    }),
  );
}

export const fetchLever = async (b: CompanyBoard) => mapLever(await getJson(leverUrl(b.slug)), b);
