import { getJson } from '../http.ts';
import { descriptionFromHtml, makeJob, toIso } from '../normalize.ts';
import type { CompanyBoard, RawJob } from '../types.ts';

type GhJob = {
  id: number; title: string; absolute_url: string; updated_at?: string; first_published?: string;
  location?: { name?: string }; content?: string; departments?: { name: string }[]; offices?: { name: string }[];
};

export const greenhouseUrl = (slug: string) => `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs?content=true`;

export function mapGreenhouse(data: { jobs?: GhJob[] }, board: CompanyBoard): RawJob[] {
  return (data.jobs ?? []).map((j) =>
    makeJob({
      id: `greenhouse:${board.slug}:${j.id}`,
      source: 'greenhouse',
      company: board.name,
      title: j.title,
      location: j.location?.name ?? '',
      url: j.absolute_url,
      description: descriptionFromHtml(j.content),
      postedAt: toIso(j.first_published ?? j.updated_at),
      tags: (j.departments ?? []).map((d) => d.name),
    }),
  );
}

export const fetchGreenhouse = async (b: CompanyBoard) => mapGreenhouse(await getJson(greenhouseUrl(b.slug)), b);
