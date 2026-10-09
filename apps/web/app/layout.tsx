import type { ReactNode } from 'react';

export const metadata = { title: '雅典健身 — 課表', description: '會員預約課程' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-Hant-TW">
      <body style={{ fontFamily: 'system-ui, sans-serif', maxWidth: 760, margin: '0 auto', padding: 16, color: '#1a1a1a', background: '#fafafa' }}>
        {children}
      </body>
    </html>
  );
}
