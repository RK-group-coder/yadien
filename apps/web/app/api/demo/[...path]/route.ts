import snapshot from '../../../demo/fixtures.json';
import type { Workspace } from '../../../sales/types';

export const dynamic = 'force-dynamic';
const fixtures = snapshot.fixtures as Record<string, any>;
const enabled = () => process.env.DEMO_MODE === 'true';
const response = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Athens-Demo': 'synthetic-read-only' } });
const unavailable = () => response({ code: 'NOT_FOUND' }, 404);
const readOnly = () => enabled() ? response({ code: 'DEMO_READ_ONLY', message: '展示版不保存資料，也不會預約、付款或成立合約。請勿輸入真實個人資料。' }, 403) : unavailable();
type Context = { params: Promise<{ path: string[] }> };

export async function GET(request: Request, { params }: Context) {
  if (!enabled()) return unavailable();
  const path = '/' + (await params).path.join('/');
  const url = new URL(request.url);
  const who = request.headers.get('x-staff-id') ?? '';
  const key = path === '/admin/me' || /^\/sales\/branches\/[^/]+$/.test(path) ? `${path}:${who}` : path;
  if (!Object.hasOwn(fixtures, key)) return response({ code: 'DEMO_UNAVAILABLE', message: '此內容尚未納入展示資料。' }, 404);
  let value = structuredClone(fixtures[key]);
  const q = url.searchParams.get('q')?.trim();
  if (path === '/admin/members' && q) value = value.filter((m: any) => `${m.name} ${m.phone}`.includes(q));
  if (/^\/branches\/[^/]+\/sessions$/.test(path) && url.searchParams.has('date')) {
    const date = url.searchParams.get('date');
    value = value.filter((s: any) => new Date(new Date(s.startAt).getTime() + 8 * 3600000).toISOString().slice(0, 10) === date);
  }
  return response(value);
}

export async function POST(request: Request, { params }: Context) {
  if (!enabled()) return unavailable();
  const path = '/' + (await params).path.join('/');
  // Only contract previews are computed. Signatures, attachments and mutations
  // are rejected before reading the request body; no persistence or outbound API.
  if (!/^\/sales\/branches\/[^/]+\/agreements\/preview$/.test(path)) return readOnly();
  if (Number(request.headers.get('content-length') ?? 0) > 4096) return response({ code: 'INVALID_INPUT' }, 413);
  let input: any;
  try { const text = await request.text(); if (text.length > 4096) return response({ code: 'INVALID_INPUT' }, 413); input = JSON.parse(text); } catch { return response({ code: 'INVALID_INPUT' }, 400); }
  const workspace = fixtures[`${path.replace('/agreements/preview', '')}:${request.headers.get('x-staff-id') ?? ''}`] as Workspace | undefined;
  const lead = workspace?.leads.find(l => l.id === input?.leadId);
  const plan = workspace?.plans.find(p => p.id === input?.planId);
  if (!lead || !plan?.terms || plan.monthlyPrice === null) return response({ code: 'INVALID_INPUT', message: '請選擇展示名單與方案。' }, 400);
  const fields: Record<string, string> = { 會員姓名: lead.name, 會員電話: lead.phone, 方案名稱: plan.name, 合約週期: plan.contractMonths ? `${plan.contractMonths} 個月` : '依方案條款', 合約金額: `NT$ ${plan.monthlyPrice} / 月`, 合約總額: plan.contractMonths ? `NT$ ${Number(plan.monthlyPrice) * plan.contractMonths}` : '依實際月份', 開始日期: snapshot.fixtureDate, 結束日期: '僅供展示，未成立合約' };
  const merge = (text: string) => text.replace(/\{\{([^{}]+)\}\}/g, (_, key: string) => fields[key.trim()] ?? '（展示欄位）');
  return response({ title: `【展示】${merge(plan.terms.title)}`, body: `展示合約・不具簽約效力，請勿填寫真實個人資料。\n\n${Object.entries(fields).map(([k, v]) => `${k}：${v}`).join('\n')}\n\n${merge(plan.terms.body)}`, fields, versionId: plan.terms.id, version: plan.terms.version, digest: 'demo-not-a-signable-document' });
}
export const PATCH = readOnly;
export const PUT = readOnly;
export const DELETE = readOnly;
