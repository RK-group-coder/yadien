import MemberApp from './member/MemberApp';

type Search = Promise<{ tenant?: string; branch?: string; member?: string }>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Member web app. Tenant / branch / member come from the URL (?tenant=&branch=&member=),
 * falling back to NEXT_PUBLIC_TENANT_ID / NEXT_PUBLIC_BRANCH_ID / NEXT_PUBLIC_MEMBER_ID.
 * (The member id is the auth stub until OTP login exists.)
 */
export default async function Page({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const tenantId = sp.tenant ?? process.env.NEXT_PUBLIC_TENANT_ID ?? '';
  const branchId = sp.branch ?? process.env.NEXT_PUBLIC_BRANCH_ID ?? '';
  const memberId = sp.member ?? process.env.NEXT_PUBLIC_MEMBER_ID ?? '';
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

  const missing = [
    !UUID_RE.test(tenantId) && 'tenant',
    !UUID_RE.test(branchId) && 'branch',
    !UUID_RE.test(memberId) && 'member',
  ].filter(Boolean) as string[];
  if (missing.length) {
    return (
      <main className="app" style={{ justifyContent: 'center', padding: 28 }}>
        <div className="empty">
          <span className="serif" style={{ fontSize: 22, fontWeight: 700 }}>雅典健身 會員</span>
          <span className="muted" style={{ fontSize: 14, lineHeight: 1.7 }}>
            請以 <code>?tenant=…&amp;branch=…&amp;member=…</code> 開啟，或在 <code>apps/web/.env.local</code> 設定
            <code> NEXT_PUBLIC_TENANT_ID</code> 等預設值（執行 seed 後會印出範例網址）。
          </span>
          <span className="muted" style={{ fontSize: 13 }}>缺少或格式不正確：{missing.join('、')}</span>
        </div>
      </main>
    );
  }
  return <MemberApp apiUrl={apiUrl} tenantId={tenantId} branchId={branchId} memberId={memberId} />;
}
