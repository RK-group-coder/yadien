'use client';
import { useRef, useState } from 'react';
import Splash from '../../member/Splash';

/** Local-only motion review; no preview controls are shipped on the member screen. */
export default function SplashPreview() {
  const [key, setKey] = useState(0), [compact, setCompact] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  function frame(ms: number) {
    container.current?.getAnimations({ subtree: true }).forEach(animation => { animation.pause(); animation.currentTime = ms; });
  }
  return <main className="splash-preview" style={{ padding: 24, background: '#e9e2d7', minHeight: '100dvh' }}>
    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 12, marginBottom: 18 }}>
      <button onClick={() => setKey(k => k + 1)}>重播完整動畫</button>
      <button onClick={() => frame(0)}>深銅色開場</button>
      <button onClick={() => frame(450)}>由暗轉亮</button>
      <button onClick={() => frame(650)}>光場與起筆</button>
      <button onClick={() => frame(1000)}>橫條展開</button>
      <button onClick={() => frame(1430)}>右腳填色</button>
      <button onClick={() => frame(1750)}>曲線填色</button>
      <button onClick={() => frame(2200)}>圖騰與 Logo 流光</button>
      <button onClick={() => frame(2700)}>完整品牌畫面</button>
      <button onClick={() => setCompact(x => !x)}>切換窄螢幕</button>
      <a href="/">返回會員首頁</a>
    </div>
    <div ref={container} className="app" style={{ width: compact ? 320 : '100%', height: compact ? 568 : 'min(740px, calc(100dvh - 110px))', borderRadius: 12 }}>
      <Splash key={key} ready={false} preview />
    </div>
  </main>;
}
