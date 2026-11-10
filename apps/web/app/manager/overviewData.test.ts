import { test } from 'node:test';
import assert from 'node:assert/strict';
import { overviewBreakdowns } from './overviewData';
import type { Workspace } from '../sales/types';

const fixture = (values: Partial<Workspace> = {}) => ({ leads: [], requests: [], renewals: [], branch: { name: 'Test', timezone: 'Asia/Taipei' }, refreshedAt: '2026-10-13T16:30:00Z', ...values } as Workspace);
test('empty stocks remain zero, not fictitious shares', () => {
  const result = overviewBreakdowns(fixture());
  assert.ok([...result.leads, ...result.requests, ...result.renewals].every(row => row.value === 0));
});
test('pending intake is exclusive and all lead status counts reconcile', () => {
  const input = fixture({ leads: [
    { id: 'a', status: 'UNBOOKED', intake: true, contactedAt: null },
    { id: 'b', status: 'UNBOOKED', intake: true, contactedAt: '2026-10-13T10:00:00Z' },
    { id: 'c', status: 'FOLLOWING', intake: false },
    { id: 'd', status: 'CONVERTED', intake: false },
  ] as Workspace['leads'] });
  const { leads } = overviewBreakdowns(input);
  assert.deepEqual(leads.map(row => row.value), [1, 1, 0, 1, 1]);
  assert.equal(leads.reduce((sum, row) => sum + row.value, 0), input.leads.length);
});
test('TO statuses are mutually exclusive; renewals use calendar days and count contracts', () => {
  const result = overviewBreakdowns(fixture({
    requests: ['PENDING', 'APPROVED', 'USED', 'REJECTED', 'PENDING'].map(status => ({ status })) as Workspace['requests'],
    renewals: [14, 21, 22, 28, 29].map(day => ({ memberId: 'same-member', endAt: `2026-10-${day}T00:00:00Z` })) as Workspace['renewals'],
  }));
  assert.deepEqual(result.requests.map(row => row.value), [2, 1, 1, 1]);
  assert.deepEqual(result.renewals.map(row => row.value), [2, 2, 1]);
});
