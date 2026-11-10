import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastContactAt, matchesContactFilters } from './contactFilters';
import type { Lead } from './types';

const now = Date.parse('2026-10-13T10:00:00+08:00');
const lead = { status: 'UNBOOKED', intake: false, contactedAt: null, contacts: [] } as Pick<Lead, 'status' | 'intake' | 'contactedAt' | 'contacts'>;
const at = (value: string) => ({ ...lead, contacts: [{ id: '1', staffName: 'Test', contactedAt: value }] });
test('only unbooked/following, excluding uncontacted manager intake', () => {
  assert.equal(matchesContactFilters(lead, 'ALL', 'ALL', now), true);
  assert.equal(matchesContactFilters({ ...lead, status: 'FOLLOWING' }, 'ALL', 'FOLLOWING', now), true);
  for (const status of ['UNVISITED', 'CONVERTED'] as const) assert.equal(matchesContactFilters({ ...lead, status }, 'ALL', 'ALL', now), false);
  assert.equal(matchesContactFilters(lead, 'ALL', 'FOLLOWING', now), false);
  assert.equal(matchesContactFilters({ ...lead, intake: true }, 'ALL', 'ALL', now), false);
});
test('never contacted is included in all date filters', () => {
  for (const filter of ['ALL', 'TODAY', '7', '21'] as const) assert.equal(matchesContactFilters(lead, filter, 'ALL', now), true);
});
test('today uses Taipei midnight, not UTC or rolling 24 hours', () => {
  assert.equal(matchesContactFilters(at('2026-10-12T15:59:59Z'), 'TODAY', 'ALL', now), true);
  assert.equal(matchesContactFilters(at('2026-10-12T16:00:00Z'), 'TODAY', 'ALL', now), false);
});
test('7 and 21 day boundaries use inclusive calendar-day differences', () => {
  for (const [date, filter, expected] of [
    ['2026-10-06T23:59:00+08:00', '7', true], ['2026-10-07T00:00:00+08:00', '7', false],
    ['2026-09-22T23:59:00+08:00', '21', true], ['2026-09-23T00:00:00+08:00', '21', false],
  ] as const) assert.equal(matchesContactFilters(at(date), filter, 'ALL', now), expected);
});
test('newest attempt or confirmed contact wins, including unsorted events', () => {
  const row = { ...at('2026-09-01T00:00:00Z'), contactedAt: '2026-10-13T01:00:00Z' };
  assert.equal(lastContactAt(row), row.contactedAt);
  assert.equal(matchesContactFilters(row, 'TODAY', 'ALL', now), false);
  row.contacts.push({ id: '2', staffName: 'Test', contactedAt: '2026-10-13T02:00:00Z' });
  assert.equal(lastContactAt(row), row.contacts[1].contactedAt);
  assert.equal(matchesContactFilters(at('2026-10-14T01:00:00Z'), 'TODAY', 'ALL', now), false);
});
