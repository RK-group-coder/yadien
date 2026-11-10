'use client';

import type { Config, Data } from '@puckeditor/core';

export type Blocks = {
  BrandHero: { title: string; subtitle: string };
  TextSection: { title: string; body: string };
  FeatureCard: { title: string; body: string; tone: 'coffee' | 'cream' };
};
export type EditorData = Data<Blocks>;

export const config: Config<Blocks> = {
  root: {
    render: ({ children }) => <main style={{ minHeight: '100vh', background: '#F1EDE4', color: '#2A1F17', fontFamily: 'system-ui, sans-serif', padding: 24, boxSizing: 'border-box' }}>{children}</main>,
  },
  components: {
    BrandHero: {
      label: '品牌主視覺',
      fields: { title: { type: 'text', label: '標題' }, subtitle: { type: 'textarea', label: '副標題' } },
      defaultProps: { title: '雅典健身', subtitle: '為每一天，找回身體的平衡。' },
      render: ({ title, subtitle }) => <section style={{ padding: '44px 24px', marginBottom: 20, borderRadius: 28, background: '#7E5E43', color: '#FFF4E2', textAlign: 'center' }}>
        <img src="/brand/athens-mark.png" alt="Athens" width={72} height={80} style={{ objectFit: 'contain', marginBottom: 18 }} />
        <h1 style={{ fontFamily: 'Georgia, serif', fontSize: 30, lineHeight: 1.3, margin: 0, overflowWrap: 'anywhere' }}>{title}</h1>
        <p style={{ lineHeight: 1.7, margin: '14px 0 0', whiteSpace: 'pre-wrap' }}>{subtitle}</p>
      </section>,
    },
    TextSection: {
      label: '標題與段落',
      fields: { title: { type: 'text', label: '標題' }, body: { type: 'textarea', label: '內容' } },
      defaultProps: { title: '從這裡開始', body: '拖曳左側區塊，在右側修改文字。這份草稿不會更動正式會員頁面。' },
      render: ({ title, body }) => <section style={{ padding: '20px 4px', marginBottom: 12, overflowWrap: 'anywhere' }}>
        <h2 style={{ margin: '0 0 12px', fontSize: 22 }}>{title}</h2><p style={{ margin: 0, lineHeight: 1.85, whiteSpace: 'pre-wrap' }}>{body}</p>
      </section>,
    },
    FeatureCard: {
      label: '重點資訊卡',
      fields: { title: { type: 'text', label: '標題' }, body: { type: 'textarea', label: '內容' }, tone: { type: 'radio', label: '配色', options: [{ label: '暖咖啡', value: 'coffee' }, { label: '奶油白', value: 'cream' }] } },
      defaultProps: { title: '專屬於你的訓練節奏', body: '在此編寫方案介紹與服務內容。', tone: 'cream' },
      render: ({ title, body, tone }) => <article style={{ padding: 26, borderRadius: 24, marginBottom: 20, background: tone === 'coffee' ? '#89694B' : '#FFFDF8', color: tone === 'coffee' ? '#FFF4E2' : '#49382C', overflowWrap: 'anywhere' }}>
        <h2 style={{ margin: '0 0 12px', fontSize: 21 }}>{title}</h2><p style={{ margin: 0, lineHeight: 1.8, whiteSpace: 'pre-wrap' }}>{body}</p>
      </article>,
    },
  },
};

export const initialData: EditorData = {
  root: { props: { title: 'Athens 本機草稿' } },
  content: [
    { type: 'BrandHero', props: { id: 'hero-initial', title: '雅典健身', subtitle: '為每一天，找回身體的平衡。' } },
    { type: 'TextSection', props: { id: 'text-initial', title: '自由編排，安心預覽', body: '這是獨立的 Puck 編輯區。可拖曳、排序及編輯區塊；儲存只會保留在目前瀏覽器。' } },
    { type: 'FeatureCard', props: { id: 'card-initial', title: '屬於 Athens 的設計語言', body: '暖咖啡、奶油白與清楚的資訊層次。', tone: 'cream' } },
  ],
};

/** Only accept this editor's text-only schema; corrupted/older local drafts cannot crash the canvas. */
export function validDraft(value: unknown): value is EditorData {
  if (!value || typeof value !== 'object') return false;
  const data = value as EditorData;
  if (!data.root || typeof data.root !== 'object' || !Array.isArray(data.content) || data.content.length > 100) return false;
  const ids = new Set<string>();
  return data.content.every(block => {
    if (!block || typeof block !== 'object' || !block.props || typeof block.props.id !== 'string' || ids.has(block.props.id)) return false;
    ids.add(block.props.id);
    const text = (v: unknown) => typeof v === 'string' && v.length <= 20000;
    if (!text(block.props.title)) return false;
    if (block.type === 'BrandHero') return text(block.props.subtitle);
    if (block.type === 'TextSection') return text(block.props.body);
    if (block.type === 'FeatureCard') return text(block.props.body) && ['coffee', 'cream'].includes(block.props.tone);
    return false;
  });
}
