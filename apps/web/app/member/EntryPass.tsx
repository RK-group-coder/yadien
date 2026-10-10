'use client';

/**
 * Entry QR code — MOCKUP ONLY. The pattern is decorative (deterministic from `seed`) and encodes
 * nothing; the real pass will come from the gate / check-in system once it exists.
 */
export interface EntryPassProps {
  memberName: string;
  branchName: string;
  seed: string;
  onClose: () => void;
}

const N = 25; // modules per side (QR version 2 size)

function mockModules(seed: string): boolean[][] {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const rnd = () => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return (h >>> 0) / 4294967296;
  };
  const grid = Array.from({ length: N }, () => Array.from({ length: N }, () => rnd() < 0.48));
  // finder patterns (7×7 rings) + their white separators, in three corners
  const finder = (r0: number, c0: number) => {
    for (let r = -1; r <= 7; r++)
      for (let c = -1; c <= 7; c++) {
        const rr = r0 + r;
        const cc = c0 + c;
        if (rr < 0 || cc < 0 || rr >= N || cc >= N) continue;
        const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
        grid[rr][cc] = r >= 0 && r <= 6 && c >= 0 && c <= 6 && ring !== 2;
      }
  };
  finder(0, 0);
  finder(0, N - 7);
  finder(N - 7, 0);
  // timing patterns
  for (let i = 8; i < N - 8; i++) grid[6][i] = grid[i][6] = i % 2 === 0;
  return grid;
}

function MockQr({ seed, size }: { seed: string; size: number }) {
  const g = mockModules(seed);
  const cells: string[] = [];
  g.forEach((row, r) => row.forEach((on, c) => on && cells.push(`M${c} ${r}h1v1h-1z`)));
  return (
    <svg width={size} height={size} viewBox={`-2 -2 ${N + 4} ${N + 4}`} shapeRendering="crispEdges" aria-hidden="true" style={{ display: 'block' }}>
      <rect x={-2} y={-2} width={N + 4} height={N + 4} fill="#FFFFFF" />
      <path d={cells.join('')} fill="#2A1F17" />
    </svg>
  );
}

export default function EntryPass({ memberName, branchName, seed, onClose }: EntryPassProps) {
  return (
    <div className="sheet-bg entry-pass-sheet" onClick={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="entry-pass-title" style={{ width: '100%', padding: '24px 22px 30px', borderRadius: '28px 28px 0 0', background: 'var(--bg)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, textAlign: 'center' }}>
        <span style={{ width: 40, height: 4, borderRadius: 2, background: 'var(--line)', opacity: 0.5 }} aria-hidden="true" />
        <span id="entry-pass-title" className="serif" style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>入場 QR Code</span>
        <span className="muted" style={{ fontSize: 14 }}>{memberName} · {branchName}</span>
        <div className="entry-pass-code" style={{ padding: 14, borderRadius: 24, background: '#FFFFFF', boxShadow: '0 10px 28px var(--navShadow)', marginTop: 4 }}>
          <MockQr seed={seed} size={216} />
        </div>
        <span style={{ fontSize: 14, lineHeight: 1.6 }}>請在入口掃描器前出示，並調亮螢幕</span>
        <span className="muted" style={{ fontSize: 12 }}>示意畫面：此 QR Code 尚未連接入場系統</span>
        <button className="press primary-btn" autoFocus onClick={onClose} style={{ width: '100%', height: 56, marginTop: 6 }}>完成</button>
      </div>
    </div>
  );
}
