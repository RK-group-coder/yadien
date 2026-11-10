import type { Metadata } from 'next';
import { renderStaffPage } from './StaffPageContent';

export const metadata: Metadata = { title: '雅典健身 店內', description: '櫃台：今日課程報到、停課與取餐訂單' };

export default function Page({ searchParams }: { searchParams: Promise<{ tenant?: string; branch?: string; staff?: string }> }) {
  return renderStaffPage(searchParams, 'sessions');
}
