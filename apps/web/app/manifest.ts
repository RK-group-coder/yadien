import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: '雅典健身 Athens Fitness',
    short_name: '雅典健身',
    description: '雅典健身會員：課程預約、會籍方案與個人檔案',
    lang: 'zh-Hant-TW',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#89694B',
    theme_color: '#89694B',
    icons: [
      { src: '/app-icons/192?v=3', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/app-icons/512?v=3', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/app-icons/maskable-512?v=3', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
