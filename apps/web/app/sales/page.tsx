import { SalesPage } from "./SalesPageContent";
export const metadata = { title: "雅典健身｜會員方案" };
export default function Page({
  searchParams,
}: {
  searchParams: Promise<{ tenant?: string; branch?: string; staff?: string }>;
}) {
  return SalesPage({ searchParams });
}
