import StaffApp from '../staff/StaffApp';
import { managerLocation } from './navigation';
import '../sales/sales.css';
import '../sales/member-workspace.css';
import '../sales/swipe-header.css';
import '../sales/tablet-workspace.css';
import './manager.css';
export const metadata = { title: "雅典健身｜主管工作區" };
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ tenant?: string; branch?: string; staff?: string; section?: string; view?: string }>;
}) {
  const q = await searchParams;
  const tenantId = q.tenant ?? process.env.NEXT_PUBLIC_TENANT_ID ?? '';
  const branchId = q.branch ?? process.env.NEXT_PUBLIC_BRANCH_ID ?? '';
  const staffId = q.staff ?? (process.env.NODE_ENV !== 'production' || process.env.DEMO_MODE === 'true' ? '11111111-1111-4111-8111-1111111111c3' : process.env.NEXT_PUBLIC_STAFF_ID ?? '');
  if (![tenantId, branchId, staffId].every(id => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))) {
    return <main className="staff-app"><div className="empty">請設定有效的 tenant、branch 與 staff 帳號參數。</div></main>;
  }
  const location = managerLocation(new URLSearchParams({ section: q.section ?? '', view: q.view ?? '' }));
  return <StaffApp key={`${tenantId}:${branchId}:${staffId}`} apiUrl={process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'} tenantId={tenantId} branchId={branchId} staffId={staffId} initialRoute={location.route} managerMode initialManagerView={location.section} />;
}
