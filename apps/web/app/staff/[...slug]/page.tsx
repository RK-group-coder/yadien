import { notFound } from 'next/navigation';
import { metadata } from '../page';
import { renderStaffPage } from '../StaffPageContent';
import { staffRouteFromPath } from '../routes';

export { metadata };

export default async function Page({ params, searchParams }: {
  params: Promise<{ slug: string[] }>;
  searchParams: Promise<{ tenant?: string; branch?: string; staff?: string }>;
}) {
  const { slug } = await params;
  const route = staffRouteFromPath(`/staff/${slug.join('/')}`);
  if (!route) notFound();
  return renderStaffPage(searchParams, route);
}
