import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLocation } from '../src/location.ts';

const cases: [string, [string | null, string | null, string | null, string | null]][] = [
  ['Toronto, ON', ['Toronto', 'ON', 'CA', null]],
  ['Toronto, ON, CA', ['Toronto', 'ON', 'CA', null]],
  ['Montréal, Québec, Canada', ['Montreal', 'QC', 'CA', null]],
  ['Vancouver, British Columbia', ['Vancouver', 'BC', 'CA', null]],
  ['Calgary', ['Calgary', 'AB', 'CA', null]],
  ['San Francisco, CA', ['San Francisco', 'CA', 'US', null]],
  ['San Francisco, CA, United States', ['San Francisco', 'CA', 'US', null]],
  ['New York, NY', ['New York', 'NY', 'US', null]],
  ['New York', ['New York', 'NY', 'US', null]],
  ['Austin, Texas', ['Austin', 'TX', 'US', null]],
  ['Seattle, Washington', ['Seattle', 'WA', 'US', null]],
  ['Washington, DC', ['Washington', 'DC', 'US', null]],
  ['California', [null, 'CA', 'US', null]],
  ['Ontario', [null, 'ON', 'CA', null]],
  ['Remote - Canada', [null, null, 'CA', 'remote']],
  ['Remote (US)', [null, null, 'US', 'remote']],
  ['US-Remote', [null, null, 'US', 'remote']],
  ['Remote, USA', [null, null, 'US', 'remote']],
  ['Canada (Remote)', [null, null, 'CA', 'remote']],
  ['Remote', [null, null, null, 'remote']],
  ['Hybrid - Austin, TX', ['Austin', 'TX', 'US', 'hybrid']],
  ['Toronto, ON (Hybrid)', ['Toronto', 'ON', 'CA', 'hybrid']],
  ['London, UK; New York, NY', ['New York', 'NY', 'US', null]],
  ['Berlin, Germany', ['Berlin', null, 'DE', null]],
  ['Ontario, Canada', [null, 'ON', 'CA', null]],
  ['Québec, Canada', [null, 'QC', 'CA', null]],
  ['Remote-Friendly (Travel Required), United States', [null, null, 'US', 'remote']],
  ['Remote (United States | Canada)', [null, null, 'US', 'remote']],
  ['', [null, null, null, null]],
];

for (const [input, want] of cases) {
  test(`parseLocation(${JSON.stringify(input)})`, () => {
    const p = parseLocation(input);
    assert.deepEqual([p.city, p.region, p.country, p.remote], want);
  });
}

test('country hint fills a missing country', () => {
  assert.equal(parseLocation('Remote', { country: 'Canada' }).country, 'CA');
  assert.equal(parseLocation('Springfield', { country: 'US' }).country, 'US');
});
