import type { Metadata } from 'next';
import StaffApp from './StaffApp';

export const metadata: Metadata = { title: '雅典健身 店內', description: '櫃台：今日課程報到、停課與取餐訂單' };

type Search = Promise<{ tenant?: string; branch?: string; staff?: string }>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * In-store staff page. Tenant / branch / staff come from the URL (?tenant=&branch=&staff=),
 * falling back to NEXT_PUBLIC_TENANT_ID / NEXT_PUBLIC_BRANCH_ID / NEXT_PUBLIC_STAFF_ID.
 * (The staff id is the auth stub until staff login exists.)
 */
export default async function Page({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const tenantId = sp.tenant ?? process.env.NEXT_PUBLIC_TENANT_ID ?? '';
  const branchId = sp.branch ?? process.env.NEXT_PUBLIC_BRANCH_ID ?? '';
  const staffId = sp.staff ?? process.env.NEXT_PUBLIC_STAFF_ID ?? '';
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

  const missing = [!UUID_RE.test(tenantId) && 'tenant', !UUID_RE.test(branchId) && 'branch', !UUID_RE.test(staffId) && 'staff'].filter(Boolean) as string[];
  if (missing.length) {
    return (
      <main className="staff-app" style={{ justifyContent: 'center', padding: 28 }}>
        <div className="empty">
          <span className="serif" style={{ fontSize: 22, fontWeight: 700 }}>雅典健身 店內</span>
          <span className="muted" style={{ fontSize: 14, lineHeight: 1.7 }}>
            請以 <code>?tenant=…&amp;branch=…&amp;staff=…</code> 開啟，或在 <code>apps/web/.env.local</code> 設定 <code>NEXT_PUBLIC_STAFF_ID</code>。
          </span>
          <span className="muted" style={{ fontSize: 13 }}>缺少或格式不正確：{missing.join('、')}</span>
        </div>
      </main>
    );
  }
  return <StaffApp apiUrl={apiUrl} tenantId={tenantId} branchId={branchId} staffId={staffId} />;
}
