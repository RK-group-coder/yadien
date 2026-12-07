import { notFound } from 'next/navigation';
import snapshot from './fixtures.json';

export const metadata = { title: '雅典健身｜展示入口', robots: { index: false, follow: false } };
export default function DemoPage() {
  if (process.env.DEMO_MODE !== 'true' || process.env.NEXT_PUBLIC_PRESENTATION_MODE === 'true') notFound();
  const links = [['會員端', '/', '預覽首頁、課程、行事曆與會員檔案'], ['銷售專員', '/sales', '方案介紹與紙本式合約預覽'], ['銷售工作區', '/sales/internal', '名單資訊、聯絡與追蹤'], ['主管端', '/manager', '營運總覽、圖表及店內管理'], ['店內人員', '/staff', '課程報到、會員與店內工作台']];
  return <main style={{ maxWidth: 820, margin: '0 auto', padding: '72px 24px', color: '#49382c' }}>
    <p style={{ letterSpacing: '.22em', fontSize: 12 }}>ATHENS FITNESS · PREVIEW</p>
    <h1>雅典健身・展示入口</h1>
    <p style={{ lineHeight: 1.8 }}>所有人物與數據均為虛構示範，資料快照日期：{snapshot.fixtureDate}。此版本僅供介面展示，不連接本機或正式資料庫。</p>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16, margin: '28px 0' }}>
      {links.map(([name, href, detail]) => <a key={href} href={href} style={{ padding: 24, background: '#fff8ed', border: '1px solid #dfd2c3', borderRadius: 20, color: 'inherit', textDecoration: 'none' }}><h2 style={{ fontSize: 20, margin: '0 0 10px' }}>{name} ↗</h2><span>{detail}</span></a>)}
    </div>
    <p style={{ lineHeight: 1.8 }}>可瀏覽、搜尋及生成展示合約；儲存、付款、預約及正式簽署不會執行。請勿輸入真實資料、上傳檔案或留下真實簽名。</p>
    <p style={{ lineHeight: 1.8 }}>銷售及主管頁首：連點兩下 Logo，再於 4.3 秒內左右滑動切換對客／內部頁面。</p>
  </main>;
}
