import { test } from 'node:test';
import assert from 'node:assert/strict';
import { managerLocation, managerUrl } from './navigation';

test('manager defaults to overview and accepts existing staff subviews', () => {
  assert.deepEqual(managerLocation(new URLSearchParams()), { section: 'overview', route: 'sessions' });
  assert.deepEqual(managerLocation(new URLSearchParams('section=staff&view=courses-coaches')), { section: null, route: 'courses-coaches' });
  assert.deepEqual(managerLocation(new URLSearchParams('section=contacts')), { section: 'contacts', route: 'sessions' });
  assert.deepEqual(managerLocation(new URLSearchParams('section=payroll')), { section: 'payroll', route: 'sessions' });
});
test('unknown views and prototype keys never become routes', () => {
  assert.deepEqual(managerLocation(new URLSearchParams('section=INVALID&view=__proto__')), { section: 'overview', route: 'sessions' });
});
test('navigation stays under manager and preserves account context', () => {
  assert.equal(managerUrl('?tenant=t&branch=b&staff=m&motion=left', null, 'orders'), '/manager?tenant=t&branch=b&staff=m&section=staff&view=orders');
  assert.equal(managerUrl('?staff=m&section=staff&view=orders', 'inbox', 'orders'), '/manager?staff=m&section=inbox');
  assert.equal(managerUrl('?staff=m&section=staff&view=orders', 'payroll', 'orders'), '/manager?staff=m&section=payroll');
});
