import CoachApp from './CoachApp';
import './coach.css';

export const metadata = { title: '雅典健身｜教練工作區', robots: { index: false, follow: false } };
export default async function Page({ searchParams }: { searchParams: Promise<{ tenant?: string; branch?: string; staff?: string; tab?: string }> }) {
  const q = await searchParams;
  const tenantId = q.tenant ?? process.env.NEXT_PUBLIC_TENANT_ID ?? '';
  const branchId = q.branch ?? process.env.NEXT_PUBLIC_BRANCH_ID ?? '';
  const staffId = q.staff ?? process.env.NEXT_PUBLIC_COACH_STAFF_ID ?? (process.env.NODE_ENV === 'development' ? '11111111-1111-4111-8111-1111111111c4' : '');
  if (![tenantId, branchId, staffId].every(id => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))) {
    return <main className="coach-app"><div className="coach-empty"><h1>教練工作區</h1><p>請設定有效的教練身份與分館。</p><a href="/workspaces">返回工作區</a></div></main>;
  }
  return <CoachApp key={`${tenantId}:${branchId}:${staffId}`} apiUrl={process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'} tenantId={tenantId} branchId={branchId} staffId={staffId} initialTab={q.tab} development={process.env.NODE_ENV === 'development'} />;
}
