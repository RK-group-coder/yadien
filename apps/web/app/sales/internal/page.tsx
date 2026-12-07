import { SalesPage } from "../SalesPageContent";
export const metadata = { title: "雅典健身｜銷售內部作業" };
export default function Page({
  searchParams,
}: {
  searchParams: Promise<{
    tenant?: string;
    branch?: string;
    staff?: string;
    motion?: string;
  }>;
}) {
  return SalesPage({ searchParams, internal: true });
}
