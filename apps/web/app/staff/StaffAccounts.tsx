'use client';
import SearchSelect from "../components/SearchSelect";

import { useCallback, useEffect, useState } from 'react';
import { errorMessage } from '../member/errors';
import { IconPlus } from '../member/icons';
import type { RoleList, StaffAccountInput, StaffAccountList, StaffApi } from './staffApi';

/** 權限管理: 角色與權限 (a role = name + permission checkboxes) and 管理帳號 (staff accounts). */
export default function StaffAccounts({ api, flash, view, onViewChange }: { api: StaffApi; flash: (m: string, e?: boolean) => void; view: 'staff' | 'roles'; onViewChange: (view: 'staff' | 'roles') => void }) {
  return (
    <div className="staff-board">
      <div className="ins-head">
        <div className="ins-seg" role="tablist" aria-label="權限管理">
          {([['staff', '管理帳號'], ['roles', '角色與權限']] as const).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={view === k} className={`press${view === k ? ' on' : ''}`} onClick={() => onViewChange(k)}>{l}</button>
          ))}
        </div>
      </div>
      {view === 'staff' ? <Accounts api={api} flash={flash} /> : <Roles api={api} flash={flash} />}
    </div>
  );
}

function Roles({ api, flash }: { api: StaffApi; flash: (m: string, e?: boolean) => void }) {
  const [list, setList] = useState<RoleList | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ name: string; permissions: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      setList(await api.roles());
    } catch (e) {
      flash(errorMessage(e), true);
    }
  }, [api, flash]);
  useEffect(() => void load(), [load]);
  if (!list) return <div className="skeleton" style={{ height: 320, borderRadius: 20 }} />;

  const cur = list.roles.find((r) => r.id === sel);
  const groups = [...new Set(list.permissions.map((p) => p.group))];
  const locked = !list.canEdit || !!cur?.owner;
  async function save() {
    if (!draft || busy) return;
    setBusy(true);
    try {
      const r = sel === 'new' ? await api.createRole(draft) : await api.updateRole(sel!, cur?.owner ? { name: draft.name } : draft);
      flash(sel === 'new' ? `已新增角色「${r.name}」` : `已儲存「${r.name}」`);
      setSel(r.id);
      await load();
    } catch (e) {
      flash(errorMessage(e), true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="crs-catalog">
      <div className="crs-cat-list">
        {list.canEdit && (
          <div className="crs-cat-tools">
            <button className="press staff-action strong" onClick={() => { setSel('new'); setDraft({ name: '', permissions: [] }); }}><IconPlus size={16} /> 新增角色</button>
          </div>
        )}
        {list.roles.map((r) => (
          <button key={r.id} className={`press crs-coach${sel === r.id ? ' on' : ''}`} onClick={() => { setSel(r.id); setDraft({ name: r.name, permissions: r.permissions }); }}>
            <span className="staff-coach-avatar serif">{r.name.charAt(0)}</span>
            <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><b style={{ fontSize: 15 }}>{r.name}</b>{r.owner && <span className="crs-type staff">最高權限</span>}</span>
              <span className="muted" style={{ fontSize: 12 }}>{r.owner ? '擁有全部權限' : `${r.permissions.length} 項權限`}</span>
            </span>
            <span className="crs-coach-load"><b className="serif">{r.staffCount}</b><small>位人員</small></span>
          </button>
        ))}
      </div>
      <section className="staff-contract-detail crs-editor">
        {!draft ? (
          <div className="empty" style={{ padding: '40px 10px' }}>
            <span className="serif" style={{ fontSize: 18, fontWeight: 700 }}>選擇一個角色</span>
            <span className="muted" style={{ fontSize: 13 }}>勾選這個角色能使用的功能；同一角色的人員權限一致。</span>
          </div>
        ) : (
          <form className="crs-form" onSubmit={(e) => { e.preventDefault(); if (draft.name.trim() && list.canEdit) void save(); }}>
            <label className="span2">
              <span>角色名稱</span>
              <input value={draft.name} maxLength={20} placeholder="例：櫃台、主管、財務" disabled={!list.canEdit} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </label>
            {cur?.owner && <p className="crs-summary span2">最高權限角色固定擁有全部權限，只能改名稱。</p>}
            {groups.map((g) => (
              <div key={g} className="crs-field span2">
                <span>{g}</span>
                <div className="acc-perms">
                  {list.permissions.filter((p) => p.group === g).map((p) => {
                    const on = !!cur?.owner || draft.permissions.includes(p.key);
                    return (
                      <label key={p.key} className={`acc-perm${on ? ' on' : ''}`}>
                        <input type="checkbox" checked={on} disabled={locked}
                          onChange={() => setDraft({ ...draft, permissions: on ? draft.permissions.filter((x) => x !== p.key) : [...draft.permissions, p.key] })} />
                        {p.label}
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
            {list.canEdit && (
              <div className="crs-actions span2">
                <button type="button" className="press staff-action" onClick={() => { setSel(null); setDraft(null); }} disabled={busy}>取消</button>
                <button type="submit" className="press staff-action strong" disabled={busy || !draft.name.trim()}>{busy ? '儲存中…' : sel === 'new' ? '新增角色' : '儲存'}</button>
              </div>
            )}
          </form>
        )}
      </section>
    </div>
  );
}

function Accounts({ api, flash }: { api: StaffApi; flash: (m: string, e?: boolean) => void }) {
  const [list, setList] = useState<StaffAccountList | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [draft, setDraft] = useState<StaffAccountInput | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      setList(await api.staffAccounts());
    } catch (e) {
      flash(errorMessage(e), true);
    }
  }, [api, flash]);
  useEffect(() => void load(), [load]);
  if (!list) return <div className="skeleton" style={{ height: 320, borderRadius: 20 }} />;

  const isMe = sel === list.me;
  const ok = !!draft && draft.name.trim().length > 0 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim()) && !!draft.roleId && draft.branchIds.length > 0;
  async function save() {
    if (!draft || busy) return;
    setBusy(true);
    try {
      const body = isMe ? { name: draft.name, email: draft.email, branchIds: draft.branchIds } : draft;
      const r = sel === 'new' ? await api.createStaff(draft) : await api.updateStaff(sel!, body);
      flash(sel === 'new' ? `已新增帳號「${r.name}」` : `已儲存「${r.name}」`);
      setSel(r.id);
      await load();
    } catch (e) {
      flash(errorMessage(e), true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="crs-catalog">
      <div className="crs-cat-list">
        {list.canEdit && (
          <div className="crs-cat-tools">
            <button className="press staff-action strong" onClick={() => { setSel('new'); setDraft({ name: '', email: '', roleId: list.roles[0]?.id ?? '', branchIds: list.branches.map((b) => b.id).slice(0, 1), active: true }); }}>
              <IconPlus size={16} /> 新增帳號
            </button>
            <span className="muted" style={{ fontSize: 12, alignSelf: 'center' }}>共 {list.staff.filter((s) => s.active).length} 個啟用中帳號</span>
          </div>
        )}
        {list.staff.map((s) => (
          <button key={s.id} className={`press crs-coach${sel === s.id ? ' on' : ''}${s.active ? '' : ' inactive'}`}
            onClick={() => { setSel(s.id); setDraft({ name: s.name, email: s.email, roleId: s.role.id, branchIds: s.branches.map((b) => b.id), active: s.active }); }}>
            <span className="staff-coach-avatar serif">{s.name.charAt(0)}</span>
            <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <b style={{ fontSize: 15 }}>{s.name}</b>
                <span className={`crs-type ${s.role.owner ? 'staff' : 'free'}`}>{s.role.name}</span>
                {s.id === list.me && <span className="staff-chip">你</span>}
                {!s.active && <span className="staff-chip tone-off">停用</span>}
              </span>
              <span className="muted" style={{ fontSize: 12 }}>{s.email} · {s.branches.map((b) => b.name).join('、') || '未指派分館'}</span>
            </span>
          </button>
        ))}
      </div>
      <section className="staff-contract-detail crs-editor">
        {!draft ? (
          <div className="empty" style={{ padding: '40px 10px' }}>
            <span className="serif" style={{ fontSize: 18, fontWeight: 700 }}>選擇一個帳號</span>
            <span className="muted" style={{ fontSize: 13 }}>帳號綁定角色與所屬分館；只能操作所屬分館的資料。</span>
          </div>
        ) : (
          <form className="crs-form" onSubmit={(e) => { e.preventDefault(); if (ok && list.canEdit) void save(); }}>
            <label>
              <span>人員名稱</span>
              <input value={draft.name} maxLength={30} disabled={!list.canEdit} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </label>
            <label>
              <span>帳號（Email）</span>
              <input type="email" value={draft.email} disabled={!list.canEdit} onChange={(e) => setDraft({ ...draft, email: e.target.value })} />
            </label>
            <label>
              <span>角色{isMe && <em className="muted">不能更改自己的角色</em>}</span>
              <SearchSelect value={draft.roleId} disabled={!list.canEdit || isMe} onChange={(e) => setDraft({ ...draft, roleId: e.target.value })}>
                {list.roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </SearchSelect>
            </label>
            <div className="crs-field">
              <span>狀態</span>
              <div className="crs-chips">
                {([[true, '啟用'], [false, '停用']] as const).map(([k, l]) => (
                  <button type="button" key={l} disabled={!list.canEdit || isMe} className={`press${draft.active === k ? ' on' : ''}`} onClick={() => setDraft({ ...draft, active: k })}>{l}</button>
                ))}
              </div>
            </div>
            <div className="crs-field span2">
              <span>所屬會館</span>
              <div className="crs-chips">
                {list.branches.map((b) => {
                  const on = draft.branchIds.includes(b.id);
                  return (
                    <button type="button" key={b.id} disabled={!list.canEdit} className={`press${on ? ' on' : ''}`}
                      onClick={() => setDraft({ ...draft, branchIds: on ? draft.branchIds.filter((x) => x !== b.id) : [...draft.branchIds, b.id] })}>
                      {on ? '✓ ' : ''}{b.name}
                    </button>
                  );
                })}
              </div>
            </div>
            <p className="crs-summary span2">登入方式目前為測試用的員工代碼；正式上線後改為 Email 登入，新帳號會收到設定密碼的信件。</p>
            {list.canEdit && (
              <div className="crs-actions span2">
                <button type="button" className="press staff-action" onClick={() => { setSel(null); setDraft(null); }} disabled={busy}>取消</button>
                <button type="submit" className="press staff-action strong" disabled={!ok || busy}>{busy ? '儲存中…' : sel === 'new' ? '新增帳號' : '儲存'}</button>
              </div>
            )}
          </form>
        )}
      </section>
    </div>
  );
}
