'use client';

import { useEffect, useRef, useState } from 'react';
import { Puck, Render } from '@puckeditor/core';
import '@puckeditor/core/no-external.css';
import './editor.css';
import { config, initialData, validDraft, type EditorData } from './config';

const STORAGE_KEY = 'athens.puck.draft.v1';

export default function Editor() {
  const [data, setData] = useState<EditorData | null>(null);
  const [preview, setPreview] = useState(false);
  const [message, setMessage] = useState('草稿僅保存在目前瀏覽器，不會發布或修改會員網站。');
  const current = useRef(initialData);
  useEffect(() => {
    let next = initialData;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved: unknown = JSON.parse(raw);
        if (validDraft(saved)) next = saved;
        else setMessage('舊草稿格式不相容，暫時載入範例；未覆寫原草稿。');
      }
    } catch { setMessage('無法讀取本機草稿；你仍可編輯並匯出 JSON。'); }
    current.current = next; setData(next);
  }, []);
  function save(next: EditorData) {
    try {
      if (!validDraft(next)) throw new Error('Invalid draft');
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setMessage('已儲存本機草稿；未發布至會員網站。');
    } catch { setMessage('儲存失敗，請使用「匯出 JSON」備份；目前編輯內容仍保留。'); }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(current.current, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'athens-puck-draft.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <div className="ath-puck-editor" data-form-flow="off">
    <div className="ath-puck-toolbar">
      <a href="/">← 會員首頁</a><strong>Athens · Puck</strong>
      <span role="status">{message}</span>
      <button type="button" disabled={!data} onClick={() => { setData(current.current); setPreview(v => !v); }}>{preview ? '返回編輯' : '預覽'}</button>
      <button type="button" disabled={!data} onClick={download}>匯出 JSON</button>
    </div>
    {!data ? <p className="ath-puck-loading">正在開啟本機編輯器…</p> : preview ? <div className="ath-puck-preview"><Render config={config} data={data} /></div> :
      <Puck config={config} data={data} onChange={next => { current.current = next; }} onPublish={save}
        headerTitle="Athens 草稿" headerPath="本機編輯區" height="calc(100dvh - 72px)"
        iframe={{ syncHostStyles: false }}
        viewports={[{ width: 390, height: 'auto', label: '手機' }, { width: 1024, height: 'auto', label: '平板' }, { width: 1440, height: 'auto', label: '桌面' }]}
        dictionary={{ 'header-publish': '儲存本機草稿', 'header-undo': '復原', 'header-redo': '重做', 'plugin-blocks': '區塊', 'plugin-components': '元件', 'plugin-fields': '內容設定', 'plugin-outline': '結構', 'outline-header-title': '頁面結構', 'label-page': '頁面', 'action-delete': '移除', 'action-duplicate': '複製' }} />}
  </div>;
}
