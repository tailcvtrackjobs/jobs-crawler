import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractCandidates, slugsFor } from '../scripts/discover.ts';

test('slugsFor derives at most 3 slugs from name and homepage', () => {
  assert.deepEqual(slugsFor('Foo Bar (YC W21)', 'https://www.foobar-app.io/careers'), ['foobar', 'foo-bar', 'foobar-app']);
  assert.deepEqual(slugsFor('Acme', 'https://acme.com'), ['acme']);
});

test('extractCandidates reads ATS links and list entries', () => {
  const md = [
    '- [Stripe](https://stripe.com) | San Francisco | Take-home',
    '| [Gamma](https://gamma.app) | Remote |',
    '- [Beta Co](https://jobs.lever.co/betaco) | Toronto',
    '- [Some Article](https://medium.com/x)',
    'Apply at https://boards.greenhouse.io/acme/jobs/1',
  ].join('\n');
  const c = extractCandidates(md);
  assert.deepEqual(c.map((x) => [x.ats ?? '-', x.slugs[0]]), [['-', 'stripe'], ['-', 'gamma'], ['lever', 'betaco'], ['greenhouse', 'acme']]);
});

test('sameCompany matches loosely', async () => {
  const { sameCompany } = await import('../scripts/discover.ts');
  assert.equal(sameCompany('Anduril Industries', 'Anduril'), true);
  assert.equal(sameCompany('Fetch', 'Fetch Rewards'), true);
  assert.equal(sameCompany('Gram Labs Inc', 'Gram Games'), true);
  assert.equal(sameCompany('Grammarly', 'Gram Games'), true);
  assert.equal(sameCompany('Acme Bank', 'Zeta Games'), false);
});
