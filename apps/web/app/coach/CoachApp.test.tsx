/**
 * Component integration checks: synthetic responses only; no backend writes.
 * Run with the existing JSDOM harness via ATHENS_JSDOM_PATH and ts-node.
 */
import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import type { Root } from 'react-dom/client';
import type { CoachMe, CoachPayroll, CoachSessions, CoachStudents } from './coachApi';

const { JSDOM } = require(process.env.ATHENS_JSDOM_PATH ?? 'jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost:5008/coach', pretendToBeVisual: true });
const globals = ['window', 'document', 'HTMLElement', 'HTMLInputElement', 'HTMLSelectElement', 'HTMLFormElement', 'HTMLDialogElement', 'Node', 'Event', 'MouseEvent', 'KeyboardEvent', 'navigator', 'location', 'history', 'localStorage', 'getComputedStyle'] as const;
const previous = new Map(globals.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
for (const key of globals) Object.defineProperty(globalThis, key, { configurable: true, value: typeof dom.window[key] === 'function' && key === 'getComputedStyle' ? dom.window[key].bind(dom.window) : dom.window[key] });
const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
const originalFetch = globalThis.fetch;
const OriginalDate = Date;
const frozenAt = OriginalDate.parse('2026-10-16T04:00:00.000Z');
class TestDate extends OriginalDate {
  constructor(value?: string | number) { super(value ?? frozenAt); }
  static now() { return frozenAt; }
}
Object.defineProperty(globalThis, 'Date', { configurable: true, value: TestDate });
dom.window.HTMLElement.prototype.scrollTo = function () {};
dom.window.HTMLElement.prototype.scrollIntoView = function () {};
dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
dom.window.HTMLDialogElement.prototype.close = function () {
  if (this.open) { this.open = false; this.dispatchEvent(new dom.window.Event('close')); }
};
const { act } = require('react') as typeof import('react');
const { createRoot } = require('react-dom/client') as typeof import('react-dom/client');
const CoachApp = require('./CoachApp').default as typeof import('./CoachApp').default;
const config = { apiUrl: 'http://synthetic.test', tenantId: 'tenant-test', branchId: 'branch-test', staffId: 'staff-test', development: false };
let root: Root | null = null;
let mode: 'ok' | 'forbidden' | 'unassigned' = 'ok';
let requests: { url: URL; method: string; headers: Headers }[] = [];
let payrollFixture: CoachPayroll;

const me: CoachMe = {
  staff: { id: 'staff-test', name: '測試教練' },
  coach: { id: 'coach-test', name: '測試教練', type: 'STAFF', avatarUrl: null, photoUrl: null, categories: [{ id: 'category-test', name: '皮拉提斯' }] },
  tenantName: '測試品牌', branches: [{ id: 'branch-test', name: '測試分館', timezone: 'Asia/Taipei' }],
};
const sessions: CoachSessions = {
  from: '2026-10-01', to: '2026-10-31', timezone: 'Asia/Taipei', sessions: [{
    id: 'session-test', startAt: '2026-10-16T01:00:00.000Z', minutes: 60, status: 'NORMAL', course: '測試核心課',
    courseType: 'GROUP', category: { code: 'PILATES', name: '皮拉提斯' }, room: { name: '測試教室', tier: 'OPEN' }, capacity: 8, bookedCount: 1,
    bookings: [{ id: 'booking-test', status: 'REDEEMED', member: { id: 'member-test', name: '測試學員', phone: '0912***789' } }],
  }],
};
const students: CoachStudents = { timezone: 'Asia/Taipei', students: [{
  id: 'member-test', name: '測試學員', phone: '0912***789', status: 'ACTIVE', lastSessionAt: sessions.sessions[0].startAt, nextSessionAt: null,
  attendedCount: 1, bookedCount: 1, history: [{ bookingId: 'booking-test', status: 'REDEEMED', sessionStatus: 'NORMAL', sessionId: 'session-test', startAt: sessions.sessions[0].startAt, minutes: 60, course: '測試核心課', courseType: 'GROUP' }],
}] };

beforeEach(() => {
  mode = 'ok'; requests = []; document.body.innerHTML = '<div id="test-root"></div>';
  history.replaceState(null, '', '/coach'); localStorage.clear(); delete document.documentElement.dataset.theme;
  payrollFixture = {
    month: '2026-10', timezone: 'Asia/Taipei', currency: 'TWD', policy: '測試規則：以已結束且至少一人核銷的課程計算。',
    coach: { id: 'coach-test', name: '測試教練', type: 'STAFF' }, rule: null, configured: false, settlement: null,
    preview: { sessionCount: 1, attendeeCount: 1, baseSalary: 0, sessionAmount: 0, attendeeAmount: 0, total: 0, cutoffAt: '2026-10-16T04:00:00.000Z', previewToken: 'synthetic-only' },
  };
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    requests.push({ url, method: init?.method ?? 'GET', headers: new Headers(init?.headers) });
    assert.equal(url.origin, 'http://synthetic.test', 'No real server may be called');
    assert.equal(init?.method ?? 'GET', 'GET', 'Coach UI is read-only');
    assert.ok(!url.pathname.startsWith('/admin'), 'Coach UI must never call admin APIs');
    if (url.pathname === '/coach/me') {
      if (mode === 'forbidden') return Response.json({ message: '此帳號沒有教練權限' }, { status: 403 });
      return Response.json(mode === 'unassigned' ? { ...me, branches: [] } : me);
    }
    if (url.pathname.endsWith('/sessions')) return Response.json(sessions);
    if (url.pathname.endsWith('/students')) return Response.json(students);
    if (url.pathname.endsWith('/payroll')) return Response.json(payrollFixture);
    throw new Error(`Unexpected synthetic request: ${url.pathname}`);
  };
});
afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  root = null;
  for (const request of requests) {
    assert.equal(request.method, 'GET');
    assert.ok(request.url.pathname.startsWith('/coach/'));
    assert.equal(request.headers.get('X-Tenant-Id'), config.tenantId);
    assert.equal(request.headers.get('X-Staff-Id'), config.staffId);
  }
});
after(() => {
  globalThis.fetch = originalFetch;
  Object.defineProperty(globalThis, 'Date', { configurable: true, value: OriginalDate });
  delete actEnvironment.IS_REACT_ACT_ENVIRONMENT;
  dom.window.close();
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

async function mount(initialTab?: string) {
  root = createRoot(document.getElementById('test-root')!);
  await act(async () => { root!.render(<CoachApp {...config} initialTab={initialTab} />); });
}
async function click(element: Element | null) {
  assert.ok(element, 'Expected interactive element');
  await act(async () => { element.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
}
function button(label: string, scope: ParentNode = document) {
  return Array.from(scope.querySelectorAll('button')).find(element => element.textContent?.trim() === label) ?? null;
}
function heading() { return document.querySelector('.coach-content h1')?.textContent; }

test('denied coach authorization shows an error without loading sessions, students or salary', async () => {
  mode = 'forbidden'; await mount();
  assert.match(document.querySelector('[role="alert"]')?.textContent ?? '', /沒有教練權限/);
  assert.equal(document.querySelector('.coach-calendar'), null);
  assert.deepEqual(requests.map(request => request.url.pathname), ['/coach/me']);
});

test('an unassigned branch never loads protected branch data', async () => {
  mode = 'unassigned'; await mount();
  assert.match(document.querySelector('.coach-content')?.textContent ?? '', /無法存取此分館/);
  assert.deepEqual(requests.map(request => request.url.pathname), ['/coach/me']);
});

test('all four coach tabs navigate with accessible active state and URL context', async () => {
  await mount();
  const nav = document.querySelector('.coach-nav')!;
  assert.equal(nav.querySelectorAll('button').length, 4);
  assert.equal(button('行事曆', nav)?.getAttribute('aria-current'), 'page');
  for (const [label, tab, title] of [['學員', 'students', '我的學員'], ['課程紀錄', 'records', '課程紀錄'], ['個人', 'settings', '個人設定']] as const) {
    await click(button(label, nav));
    assert.equal(new URLSearchParams(location.search).get('tab'), tab);
    assert.equal(button(label, nav)?.getAttribute('aria-current'), 'page');
    assert.equal(heading(), title);
  }
  await click(button('行事曆', nav));
  assert.ok(document.querySelector('.coach-calendar'));
  assert.ok(requests.every(request => !request.url.pathname.endsWith('/payroll')), 'Salary is loaded only on explicit entry');
});

test('session and student dialogs show scoped course/attendance details and close', async () => {
  await mount();
  await click(document.querySelector('.coach-session'));
  let detail = document.querySelector<HTMLDialogElement>('.coach-detail')!;
  assert.equal(detail.open, true);
  assert.equal(document.getElementById('coach-detail-title')?.textContent, '測試核心課');
  assert.match(detail.textContent ?? '', /測試學員/);
  assert.match(detail.textContent ?? '', /已核銷/);
  assert.match(detail.textContent ?? '', /0912\*\*\*789/);
  await click(detail.querySelector('[aria-label="關閉詳細資料"]'));
  assert.equal(detail.open, false);
  await click(button('學員', document.querySelector('.coach-nav')!));
  await click(document.querySelector('.coach-student-card'));
  detail = document.querySelector<HTMLDialogElement>('.coach-detail')!;
  assert.equal(detail.open, true);
  assert.equal(document.getElementById('coach-detail-title')?.textContent, '測試學員');
  assert.match(detail.textContent ?? '', /與你的授課紀錄/);
  assert.match(detail.textContent ?? '', /測試核心課/);
  await click(detail.querySelector('[aria-label="關閉詳細資料"]'));
  assert.equal(detail.open, false);
});

test('unconfigured payroll labels rates as 未設定 instead of implicitly zero', async () => {
  await mount('settings');
  await click(document.querySelector('.coach-earnings-entry'));
  const lines = document.querySelector('.coach-pay-lines')!;
  assert.equal(document.querySelector('.coach-pay-summary strong')?.textContent, '待設定');
  assert.equal(Array.from(lines.querySelectorAll('small')).filter(element => element.textContent?.includes('未設定')).length, 2);
  assert.doesNotMatch(lines.textContent ?? '', /×\s*(?:NT\$|\$)?\s*0/);
  assert.ok(requests.some(request => request.url.pathname.endsWith('/payroll') && request.url.searchParams.get('month') === '2026-10'));
  assert.equal(lines.querySelector('input,button'), null, 'Coach cannot edit salary');
});

test('settled salary uses the locked snapshot rather than current preview rates', async () => {
  payrollFixture.configured = true;
  payrollFixture.rule = { baseSalary: 99000, perSession: 9000, perAttendee: 900, updatedAt: '2026-10-16T03:00:00.000Z' };
  payrollFixture.preview = { ...payrollFixture.preview, baseSalary: 99000, sessionAmount: 9000, attendeeAmount: 900, total: 108900 };
  payrollFixture.settlement = { id: 'settlement-test', month: '2026-10', baseSalary: 12000, perSession: 600, perAttendee: 50, sessionCount: 1, attendeeCount: 1, sessionAmount: 600, attendeeAmount: 50, total: 12650, cutoffAt: '2026-10-16T01:00:00.000Z', finalizedAt: '2026-10-16T02:00:00.000Z', timezone: 'Asia/Taipei', currency: 'TWD', policy: '封存測試規則' };
  await mount('settings'); await click(document.querySelector('.coach-earnings-entry'));
  assert.match(document.querySelector('.coach-pay-summary strong')?.textContent ?? '', /12,650/);
  assert.doesNotMatch(document.querySelector('.coach-pay-lines')?.textContent ?? '', /99,000|9,000|108,900/);
  assert.match(document.querySelector('.coach-pay-policy')?.textContent ?? '', /封存測試規則/);
});

test('display preferences persist locally and survive remount without write APIs', async () => {
  await mount('settings');
  await click(button('深色模式')); await click(button('緊湊'));
  assert.equal(localStorage.getItem('athens.theme'), '"dark"');
  assert.equal(localStorage.getItem('athens.coach.compact.staff-test'), 'true');
  assert.equal(document.documentElement.dataset.theme, 'dark');
  assert.ok(document.querySelector('.coach-app.is-compact'));
  assert.match(document.querySelector('.coach-preferences [role="status"]')?.textContent ?? '', /已儲存/);
  await act(async () => root?.unmount()); root = null;
  await mount('settings');
  assert.equal(button('深色模式')?.getAttribute('aria-pressed'), 'true');
  assert.equal(button('緊湊')?.getAttribute('aria-pressed'), 'true');
  assert.ok(document.querySelector('.coach-app.is-compact'));
});
