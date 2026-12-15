/** Sources as listed in manifest.json, with what the app must show for attribution. */
export const SOURCES = [
  { id: 'greenhouse', name: 'Greenhouse job boards', terms: 'Public Job Board API published by each employer', attribution: null },
  { id: 'lever', name: 'Lever job boards', terms: 'Public Postings API published by each employer', attribution: null },
  { id: 'ashby', name: 'Ashby job boards', terms: 'Public Job Postings API published by each employer', attribution: null },
  {
    id: 'usajobs',
    name: 'USAJOBS',
    terms: 'https://developer.usajobs.gov/guides/terms-of-service',
    attribution: 'Source: USAJOBS (data.usajobs.gov). Unofficial copy, not endorsed by OPM; apply on the official announcement.',
  },
  {
    id: 'freehire',
    name: 'freehire.me',
    terms: 'https://freehire.me/terms#data-licence (API plan)',
    attribution: null,
  },
];
