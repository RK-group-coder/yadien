import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '雅典健身 會員',
  description: '會員預約課程、查看方案與我的預約',
  // "Add to Home Screen" on iPhone opens full screen; phone numbers in the page are not auto-linked
  appleWebApp: { capable: true, title: '雅典健身', statusBarStyle: 'default' },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F1EDE4' },
    { media: '(prefers-color-scheme: dark)', color: '#1A1410' },
  ],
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
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=GFS+Didot&family=Noto+Sans+TC:wght@400;500;700&family=Noto+Serif+TC:wght@500;700&display=swap" />
      </head>
      <body>{children}</body>
    </html>
  );
}
