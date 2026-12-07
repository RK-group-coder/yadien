import { renderAppIcon } from '../render';

export const runtime = 'nodejs';
export const dynamic = 'force-static';
export const dynamicParams = false;
const variants = ['32', '180', '192', '512', 'maskable-512'] as const;

export function generateStaticParams() {
  return variants.map(variant => ({ variant }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ variant: string }> }) {
  const { variant } = await params;
  if (!variants.includes(variant as typeof variants[number])) return new Response('Not found', { status: 404 });
  return renderAppIcon(variant === 'maskable-512' ? 512 : Number(variant), variant === 'maskable-512');
}
