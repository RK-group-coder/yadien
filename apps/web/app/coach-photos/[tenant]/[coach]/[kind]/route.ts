const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Serves uploaded coach photos from the API under the web origin, so a stored relative URL works in every page. */
export async function GET(_req: Request, { params }: { params: Promise<{ tenant: string; coach: string; kind: string }> }) {
  const { tenant, coach, kind } = await params;
  if (!UUID.test(tenant) || !UUID.test(coach) || !['avatar', 'photo'].includes(kind)) return new Response('Not found', { status: 404 });
  const api = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001').replace(/\/$/, '');
  const upstream = await fetch(`${api}/coach-images/${coach}/${kind}`, { headers: { 'X-Tenant-Id': tenant }, cache: 'no-store' }).catch(() => null);
  if (!upstream?.ok) return new Response('Not found', { status: 404 });
  return new Response(upstream.body, { headers: { 'Content-Type': upstream.headers.get('content-type') ?? 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } });
}
