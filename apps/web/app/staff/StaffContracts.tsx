'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../member/api';
import { errorMessage } from '../member/errors';
import { fmtYmd, localDateOf, money } from '../member/format';
import type { ContractList, ContractScope, StaffApi, StaffContractVersion } from './staffApi';

/**
 * 合約設定 tab of the staff page: the general member rules (會員規章) and each monthly plan's contract.
 * Publishing never edits the current text — it adds the next version; members who signed an older
 * version keep it. Contract administrators and sales managers may publish.
 */
export interface StaffContractsProps {
  api: StaffApi;
  tz: string;
  flash: (msg: string, error?: boolean) => void;
}

const TITLE_MAX = 80;
const BODY_MAX = 20_000;
const scopeKey = (s: ContractScope) => s.passPlan?.id ?? 'general';
const scopeName = (s: ContractScope) => s.passPlan?.name ?? '會員規章';

export default function StaffContracts({ api, tz, flash }: StaffContractsProps) {
  const [list, setList] = useState<ContractList | null>(null);
  const [selKey, setSelKey] = useState('general');
  /** an older version being read from the history; null = the current one */
  const [viewing, setViewing] = useState<StaffContractVersion | null>(null);
  const [draft, setDraft] = useState<{ title: string; body: string } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const bodyInput = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(async () => {
    try {
      setList(await api.contracts());
    } catch (e) {
      flash(errorMessage(e), true);
    }
  }, [api, flash]);
  useEffect(() => void load(), [load]);

  const day = (at: string) => fmtYmd(localDateOf(at, tz));
  const scopes = list?.scopes ?? [];
  const sel = scopes.find((s) => scopeKey(s) === selKey) ?? scopes[0] ?? null;
  const dirty = !!draft && !!sel && (draft.title !== (sel.current?.title ?? '') || draft.body !== (sel.current?.body ?? ''));

  function pick(s: ContractScope) {
    if (scopeKey(s) === selKey) return;
    if (dirty && !window.confirm('尚未發布的修改會被捨棄，確定要切換嗎？')) return;
    setSelKey(scopeKey(s));
    setViewing(null);
    setDraft(null);
  }
  async function view(id: string) {
    if (sel?.current?.id === id) return setViewing(null);
    try {
      setViewing(await api.contract(id));
    } catch (e) {
      flash(errorMessage(e), true);
    }
  }
  function startEdit() {
    if (!sel) return;
    setViewing(null);
    setDraft({ title: sel.current?.title ?? `${scopeName(sel)}${sel.passPlan ? ' 會員合約' : ''}`, body: sel.current?.body ?? '' });
  }
  async function publish() {
    if (!sel || !draft || busy) return;
    setBusy(true);
    try {
      const v = await api.publishContract({ passPlanId: sel.passPlan?.id ?? null, title: draft.title.trim(), body: draft.body.trim() });
      flash(`已發布「${scopeName(sel)}」第 ${v.version} 版`);
      setDraft(null);
      setConfirming(false);
      await load();
    } catch (e) {
      flash(errorMessage(e), true);
      setConfirming(false);
      if (e instanceof ApiError && e.code === 'CONTRACT_VERSION_CONFLICT') await load();
    } finally {
      setBusy(false);
    }
  }

  if (list === null) return <div className="staff-board"><div className="skeleton" style={{ height: 320, borderRadius: 20 }} /></div>;

  return (
    <div className="staff-board staff-contracts">
      <ol className="staff-contract-list" aria-label="合約">
        {scopes.map((s) => {
          const signed = s.history.reduce((n, h) => n + h.signedCount, 0);
          const on = sel && scopeKey(s) === scopeKey(sel);
          return (
            <li key={scopeKey(s)}>
              <button className={`press staff-contract-item${on ? ' on' : ''}${s.passPlan && !s.passPlan.active ? ' inactive' : ''}`} aria-pressed={!!on} onClick={() => pick(s)}>
                <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <span style={{ fontSize: 15, fontWeight: 700 }}>{scopeName(s)}{s.passPlan && !s.passPlan.active ? '（已停售）' : ''}</span>
                  <span className="muted" style={{ fontSize: 12 }}>
                    {s.passPlan ? `${s.passPlan.contractMonths ? `綁約 ${s.passPlan.contractMonths} 個月` : '無綁約'}${s.passPlan.monthlyPrice ? ` · ${money(s.passPlan.monthlyPrice)} / 月` : ''}` : '全體會員適用'}
                    {signed > 0 ? ` · ${signed} 位已簽署` : ''}
                  </span>
                </span>
                {s.current ? <span className="staff-chip">第 {s.current.version} 版</span> : <span className="staff-chip tone-soon">尚未設定</span>}
              </button>
            </li>
          );
        })}
      </ol>
      {sel && renderDetail(sel)}
      {confirming && sel && draft && renderConfirm(sel)}
    </div>
  );

  function renderDetail(s: ContractScope) {
    const shown = viewing ?? s.current;
    return (
      <section className="staff-contract-detail" aria-label={`${scopeName(s)} 合約`}>
        <div className="staff-roster-head">
          <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span className="serif" style={{ fontSize: 20, fontWeight: 700 }}>{scopeName(s)}</span>
            <span className="muted" style={{ fontSize: 13 }}>
              {s.current ? `現行第 ${s.current.version} 版 · ${day(s.current.publishedAt)} 由 ${s.current.publishedBy} 發布` : '尚未發布任何版本'}
            </span>
          </span>
          {!draft && list!.canEdit && <button className="press staff-action strong" onClick={startEdit}>{s.current ? '編輯條款' : '建立條款'}</button>}
          {!list!.canEdit && <span className="staff-chip tone-past">僅授權主管可編輯</span>}
        </div>

        {draft ? renderEditor(s) : (
          <>
            {viewing && (
              <p className="staff-contract-banner">
                正在檢視舊版（第 {viewing.version} 版，{day(viewing.publishedAt)} 發布）
                <button className="press" onClick={() => setViewing(null)}>回到現行版本</button>
              </p>
            )}
            {shown ? (
              <article className="contract-body staff-contract-text">
                <h3 className="serif" style={{ fontSize: 18, margin: '14px 0 4px' }}>{shown.title}</h3>
                {shown.body.split(/\n{2,}/).map((block, i) => {
                  const [first, ...rest] = block.split('\n');
                  return (
                    <section key={i}>
                      {rest.length > 0 && <h3>{first}</h3>}
                      <p>{rest.length ? rest.join('\n') : first}</p>
                    </section>
                  );
                })}
              </article>
            ) : (
              <p className="muted" style={{ margin: '18px 4px', fontSize: 14 }}>
                {s.passPlan ? '這個方案還沒有合約條款，會員端會顯示「店家尚未提供合約內容」。' : '還沒有會員規章。'}
              </p>
            )}
          </>
        )}

        {s.history.length > 0 && (
          <details className="staff-contract-history" open={s.history.length > 1}>
            <summary>版本紀錄（{s.history.length}）</summary>
            <ul>
              {s.history.map((h) => {
                const isShown = (viewing?.id ?? s.current?.id) === h.id;
                return (
                  <li key={h.id}>
                    <button className={`press${isShown ? ' on' : ''}`} onClick={() => void view(h.id)} disabled={!!draft}>
                      <b>第 {h.version} 版</b>
                      <span className="muted">{day(h.publishedAt)} · {h.publishedBy}</span>
                      <span style={{ marginLeft: 'auto' }}>{h.signedCount} 位簽署{h.id === s.current?.id ? ' · 現行' : ''}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </details>
        )}
      </section>
    );
  }

  function renderEditor(s: ContractScope) {
    const d = draft!;
    const ok = d.title.trim().length > 0 && d.title.trim().length <= TITLE_MAX && d.body.trim().length > 0 && d.body.length <= BODY_MAX;
    return (
      <form className="staff-contract-editor" onSubmit={(e) => { e.preventDefault(); if (ok && dirty) setConfirming(true); }}>
        <label>
          <span>標題</span>
          <input value={d.title} maxLength={TITLE_MAX} onChange={(e) => setDraft({ ...d, title: e.target.value })} />
        </label>
        {s.passPlan && <div className="contract-merge-fields">
          <strong>自動帶入欄位</strong>
          <p className="muted">點選插入游標位置。生成合約時才填入實際資料；合約金額指成交月費。</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {list?.fields.map(field => <button type="button" className="press staff-action" key={field.key} title={field.description} onClick={() => {
              const el = bodyInput.current;
              const start = el?.selectionStart ?? d.body.length, end = el?.selectionEnd ?? start;
              const token = `{{${field.key}}}`;
              const value = d.body.slice(0, start) + token + d.body.slice(end);
              if (value.length > BODY_MAX) return;
              setDraft({ ...d, body: value });
              requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + token.length, start + token.length); });
            }}>{field.key}</button>)}
          </div>
        </div>}
        <label>
          <span>條款內容<em className="muted">每條之間空一行；每條的第一行會顯示為標題（例：第一條　方案內容）</em></span>
          <textarea ref={bodyInput} value={d.body} rows={18} maxLength={BODY_MAX} onChange={(e) => setDraft({ ...d, body: e.target.value })}
            placeholder={'第一條　方案內容\n本方案月費……\n\n第二條　合約期間\n……'} />
          <em className="muted" style={{ alignSelf: 'flex-end' }}>{d.body.length.toLocaleString()} / {BODY_MAX.toLocaleString()} 字</em>
        </label>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button type="button" className="press staff-action" onClick={() => (!dirty || window.confirm('捨棄這次的修改？')) && setDraft(null)}>取消</button>
          <button type="submit" className="press staff-action strong" disabled={!ok || !dirty}>發布為第 {(s.current?.version ?? 0) + 1} 版</button>
        </div>
      </form>
    );
  }

  function renderConfirm(s: ContractScope) {
    const next = (s.current?.version ?? 0) + 1;
    const signed = s.history.reduce((n, h) => n + h.signedCount, 0);
    return (
      <div className="sheet-bg staff-stop-sheet" onClick={(e) => e.target === e.currentTarget && !busy && setConfirming(false)}>
        <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="publish-title"
          style={{ width: '100%', maxWidth: 520, margin: '0 auto', padding: '26px 22px calc(30px + var(--sab))', borderRadius: '24px 24px 0 0', background: 'var(--bg)', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <span id="publish-title" className="serif" style={{ fontSize: 22, fontWeight: 700 }}>發布「{scopeName(s)}」第 {next} 版？</span>
          <span className="muted" style={{ fontSize: 14, lineHeight: 1.7 }}>
            發布後，{s.passPlan ? '之後簽約的會員會適用新版' : '全體會員會在會員檔案看到新版規章'}。
            {signed > 0 ? `已簽署舊版的 ${signed} 位會員仍保留他們簽署時的版本，不會被改動。` : ''}
            已發布的版本無法修改或刪除，只能再發布新版。
          </span>
          <div style={{ display: 'flex', gap: 3, marginTop: 4 }}>
            <button type="button" className="press" onClick={() => setConfirming(false)} disabled={busy} style={{ flex: 1, height: 54, borderRadius: '999px 8px 8px 999px', background: 'var(--soft)', color: 'var(--accentDeep)', fontWeight: 500 }}>再檢查一下</button>
            <button type="button" className="press" onClick={() => void publish()} disabled={busy} style={{ flex: 1, height: 54, borderRadius: '8px 999px 999px 8px', background: 'var(--accent)', color: 'var(--onAccent)', fontWeight: 500 }}>
              {busy ? '發布中…' : `確定發布第 ${next} 版`}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
