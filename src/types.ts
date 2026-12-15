export const SCHEMA_VERSION = 1;

export type Ats = 'greenhouse' | 'lever' | 'ashby';
export type Source = Ats | 'usajobs' | 'freehire';
export type Remote = 'remote' | 'hybrid' | 'onsite' | null;

export type CompanyBoard = { ats: Ats; slug: string; name: string };

/** One job as published. See docs/SCHEMA.md. */
export type Job = {
  id: string;
  source: Source;
  company: string;
  title: string;
  titleNorm: string;
  location: string;
  city: string | null;
  region: string | null;
  country: string | null;
  remote: Remote;
  description: string;
  url: string;
  postedAt: string | null;
  firstSeen: string;
  lastSeen: string;
  tags: string[];
};

/** A job as a mapper returns it, before the run stamps firstSeen/lastSeen. */
export type RawJob = Omit<Job, 'firstSeen' | 'lastSeen'>;

/** The feed a job came from, e.g. "greenhouse:stripe" or "usajobs". Encoded in the id. */
export const feedOf = (id: string) => id.split(':').slice(0, 2).join(':').replace(/:$/, '');
