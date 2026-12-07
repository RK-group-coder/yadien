"use client";
import { memo } from 'react';

type SignedCopy = { id: string; signerName: string; signature: number[][][]; signedAt: string };
const escape = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function signatureSvg(strokes: number[][][]) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 700 220" role="img" aria-label="手寫簽名"><rect width="700" height="220" fill="white"/>${strokes.map(stroke => `<polyline points="${stroke.map(p => p.map((v, i) => Number.isFinite(v) ? Math.max(0, Math.min(1, v)) * (i ? 220 : 700) : 0).join(',')).join(' ')}" fill="none" stroke="#49382c" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`).join('')}</svg>`;
}

export function contractHtml(title: string, body: string, signed?: SignedCopy) {
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${escape(title)}</title><style>html{color-scheme:light}body{margin:0;padding:32px 28px;background:#fffdf9;color:#3c3027;font:15px/1.85 system-ui,sans-serif}h1{font-size:24px;line-height:1.5;margin:0 0 24px}article{white-space:pre-wrap;overflow-wrap:anywhere}footer{border-top:1px solid #dfd2c3;margin-top:32px;padding-top:20px}svg{display:block;width:100%;max-width:520px}small{color:#746556;overflow-wrap:anywhere}@media print{body{background:white;padding:0}footer{break-inside:avoid}}</style></head><body><h1>${escape(title)}</h1><article>${escape(body)}</article>${signed ? `<footer><p>簽署人：${escape(signed.signerName)}<br>簽署時間：${escape(signed.signedAt)}<br><small>簽約紀錄編號：${escape(signed.id)}</small></p>${signatureSvg(signed.signature)}</footer>` : ''}</body></html>`;
}

export default memo(function ContractDocument({ title, body }: { title: string; body: string }) {
  // Render as escaped React text in the signing sheet, not a second scrollable
  // document. Preserve the exact server-generated wording and line breaks.
  return <section className="sal-contract-text" aria-label={`合約內容：${title}`}>
    <h2>{title}</h2>
    <div className="sal-contract-body">{body}</div>
  </section>;
});

function download(content: string, type: string, filename: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export function ContractDownloads({ title, body, signed }: { title: string; body: string; signed: SignedCopy }) {
  return <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', margin: '18px 0' }}>
    <button className="press contract-open" onClick={() => download(contractHtml(title, body, signed), 'text/html;charset=utf-8', `合約-${signed.id}.html`)}>下載已簽合約（HTML）</button>
    <button className="press contract-open" onClick={() => download(signatureSvg(signed.signature), 'image/svg+xml', `簽名-${signed.id}.svg`)}>下載簽名檔</button>
  </div>;
}
