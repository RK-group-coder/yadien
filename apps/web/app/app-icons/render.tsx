import { ImageResponse } from 'next/og';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Render the existing brand mark, without changing its silhouette. */
export async function renderAppIcon(size: number, maskable = false) {
  const mark = await readFile(join(process.cwd(), 'public/brand/athens-mark.png'));
  // Maskable icons keep the entire mark inside the central 80% safe circle.
  const markSize = Math.round(size * (maskable ? .56 : .65));
  return new ImageResponse(
    <div style={{
      width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'linear-gradient(145deg, #89694B 0%, #705039 55%, #62462F 100%)',
    }}>
      {/* Square, opaque artwork: iOS/Android apply their own corner masks. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`data:image/png;base64,${mark.toString('base64')}`} width={markSize} height={markSize} alt="" />
    </div>,
    { width: size, height: size, headers: { 'Cache-Control': 'public, max-age=86400' } },
  );
}
