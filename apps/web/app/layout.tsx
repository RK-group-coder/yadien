import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import './globals.css';
import './components/search-select.css';
import './components/pill-nav.css';
import './components/form-fields.css';
import './manager/operations-charts.css';
import FormFlow from './components/FormFlow';
import WorkspaceSessionProvider from './sales/WorkspaceSession';

export const metadata: Metadata = {
  title: '雅典健身 會員',
  description: '會員預約課程、查看方案與我的預約',
  applicationName: '雅典健身',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/app-icons/32?v=3', sizes: '32x32', type: 'image/png' },
      { url: '/app-icons/192?v=3', sizes: '192x192', type: 'image/png' },
    ],
    apple: [{ url: '/app-icons/180?v=3', sizes: '180x180', type: 'image/png' }],
  },
  // "Add to Home Screen" on iPhone opens full screen; phone numbers in the page are not auto-linked
  appleWebApp: { capable: true, title: '雅典健身', statusBarStyle: 'default' },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#F1EDE4',
};

// Apply the saved light/dark override before first paint (no flash). Storage may be blocked.
const themeInit = `try{var t=JSON.parse(localStorage.getItem('athens.theme'));if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-Hant-TW" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInit }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=GFS+Didot&family=Noto+Sans+TC:wght@400;500;600;700&family=Noto+Serif+TC:wght@500;700&display=swap" />
      </head>
      <body>
        {process.env.DEMO_MODE === 'true' && process.env.NEXT_PUBLIC_PRESENTATION_MODE !== 'true' && <a href="/demo" style={{ position: 'fixed', top: 4, left: '50%', transform: 'translateX(-50%)', zIndex: 10000, padding: '4px 12px', borderRadius: 99, background: '#fff8ed', color: '#49382c', border: '1px solid #cbbba6', fontSize: 11, whiteSpace: 'nowrap', textDecoration: 'none' }}>展示版 · 虛構資料 · 不保存 · 切換身份 ↗</a>}
        <FormFlow /><WorkspaceSessionProvider>{children}</WorkspaceSessionProvider>
      </body>
    </html>
  );
}
