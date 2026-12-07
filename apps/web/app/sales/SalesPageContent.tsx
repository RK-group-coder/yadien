import SalesApp from "./SalesApp";
import "./sales.css";
import "./member-workspace.css";
import "./swipe-header.css";
import "./tablet-workspace.css";
type Search = Promise<{
  tenant?: string;
  branch?: string;
  staff?: string;
  motion?: string;
}>;
export async function SalesPage({
  searchParams,
  manager = false,
  internal = false,
}: {
  searchParams: Search;
  manager?: boolean;
  internal?: boolean;
}) {
  const q = await searchParams,
    demo = process.env.NODE_ENV !== "production" || process.env.DEMO_MODE === 'true';
  const tenantId = q.tenant ?? process.env.NEXT_PUBLIC_TENANT_ID ?? "";
  const branchId = q.branch ?? process.env.NEXT_PUBLIC_BRANCH_ID ?? "";
  const staffId =
    q.staff ??
    (demo
      ? manager
        ? "11111111-1111-4111-8111-1111111111c3"
        : "11111111-1111-4111-8111-1111111111c2"
      : (process.env.NEXT_PUBLIC_STAFF_ID ?? ""));
  if (
    ![tenantId, branchId, staffId].every((s) =>
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s),
    )
  )
    return (
      <main className="sal-app">
        <p>請設定 tenant、branch 與 staff 帳號參數。</p>
      </main>
    );
  return (
    <SalesApp
      key={`${staffId}:${internal}`}
      tenantId={tenantId}
      branchId={branchId}
      staffId={staffId}
      apiUrl={process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001"}
      initialManager={manager}
      internalPage={internal}
      arrival={
        q.motion === "left" || q.motion === "right" ? q.motion : undefined
      }
      demo={demo}
    />
  );
}
