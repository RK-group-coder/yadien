import { test } from 'node:test';
import assert from 'node:assert/strict';
import snapshot from './fixtures.json';
import { GET, POST, PATCH, DELETE } from '../api/demo/[...path]/route';

test('demo is opt-in, synthetic read-only, and supports all captured views', async () => {
  const previous = process.env.DEMO_MODE;
  const request = (path: string, staff = '') => new Request(`http://localhost/api/demo${path}`, { headers: { 'x-staff-id': staff } });
  const context = (path: string) => ({ params: Promise.resolve({ path: path.slice(1).split('/') }) });
  try {
    delete process.env.DEMO_MODE;
    assert.equal((await GET(request('/me/profile'), context('/me/profile'))).status, 404);
    assert.equal((await POST(request('/bookings'), context('/bookings'))).status, 404);
    process.env.DEMO_MODE = 'true';
    for (const key of Object.keys(snapshot.fixtures)) {
      const [path, staff] = key.split(':');
      const result = await GET(request(path, staff), context(path));
      assert.equal(result.status, 200, key);
      assert.equal(result.headers.get('x-athens-demo'), 'synthetic-read-only');
    }
    assert.equal((await GET(request('/unknown'), context('/unknown'))).status, 404);
    assert.equal((await POST(request('/bookings'), context('/bookings'))).status, 403);
    assert.equal((await PATCH()).status, 403);
    assert.equal((await DELETE()).status, 403);
    const key = '/sales/branches/11111111-1111-4111-8111-1111111111b1';
    for (const staff of ['11111111-1111-4111-8111-1111111111c2', '11111111-1111-4111-8111-1111111111c3']) {
      const workspace = await (await GET(request(key, staff), context(key))).json();
      const plan = workspace.plans.find((p: any) => p.terms && p.monthlyPrice !== null);
      const lead = workspace.leads.find((l: any) => l.ownerId === staff);
      assert.ok(plan && lead);
      const path = key + '/agreements/preview';
      const preview = await POST(new Request('http://localhost/api/demo' + path, { method: 'POST', headers: { 'x-staff-id': staff }, body: JSON.stringify({ planId: plan.id, leadId: lead.id }) }), context(path));
      assert.equal(preview.status, 200);
      assert.ok((await preview.json()).body.includes('不具簽約效力'));
      assert.equal((await POST(request(key + '/agreements'), context(key + '/agreements'))).status, 403);
    }
  } finally { if (previous === undefined) delete process.env.DEMO_MODE; else process.env.DEMO_MODE = previous; }
});
