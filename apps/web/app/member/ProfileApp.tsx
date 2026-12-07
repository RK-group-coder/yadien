'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { Api, ContractTerms, MembershipStatus, Profile, Summary } from './api';
import { errorMessage } from './errors';
import { fmtYmd, localDateOf, maskPhone, priceLabel } from './format';
import { IconChevron, IconContract } from './icons';
import { BackBtn } from './ui';
import { ContractDownloads } from '../components/ContractDocument';
import { SignatureDrawing } from '../sales/Signature';

/**
 * 會員檔案 (bottom-nav tab): the member's ID card, each membership with its contract terms, point wallets,
 * and preferences. Contract text opens in its own reader screen. Owns its sub-screens like CafeApp.
 */
export interface ProfileAppProps {
  api: Api;
  tz: string;
  branchName: string;
  wallets: Summary['wallets'];
  /** preference rows (dark mode, reminders) — their state lives in MemberApp */
  prefs: ReactNode[];
  /** the bottom nav shows on the profile itself, not in the contract reader */
  onNavVisible: (visible: boolean) => void;
  flash: (msg: string, error?: boolean) => void;
}

type ProfileScreen = 'profile' | 'contract';
interface Reading { terms: ContractTerms; heading: string; signedAt: string | null; newerVersion: number | null; general: boolean; signedCopy?: Profile['memberships'][number]['signedCopy'] }

const STATUS: Record<MembershipStatus, string> = { ACTIVE: '生效中', PAUSED: '暫停中', CANCELLED: '已終止', EXPIRED: '已到期' };

/** Rounded group corners: outer corners round, inner ones tight — same rhythm as the other lists. */
const groupRadius = (i: number, n: number) => (n === 1 ? 24 : i === 0 ? '24px 24px 8px 8px' : i === n - 1 ? '8px 8px 24px 24px' : 8);

export default function ProfileApp({ api, tz, branchName, wallets, prefs, onNavVisible, flash }: ProfileAppProps) {
  const [screen, setScreen] = useState<ProfileScreen>('profile');
  const [dir, setDir] = useState<'fwd' | 'back'>('fwd');
  const [screenKey, setScreenKey] = useState(0);
  const [profile, setProfile] = useState<Profile | null | 'error'>(null);
  const [reading, setReading] = useState<Reading | null>(null);

  const load = useCallback(async () => {
    try {
      setProfile(await api.profile());
    } catch (e) {
      setProfile('error');
      flash(errorMessage(e), true);
    }
  }, [api, flash]);
  useEffect(() => void load(), [load]);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) void load(); };
    const timer = setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, [load]);
  useEffect(() => onNavVisible(screen === 'profile'), [screen, onNavVisible]);

  function open(r: Reading) {
    setReading(r);
    setScreen('contract');
    setDir('fwd');
    setScreenKey((k) => k + 1);
  }
  function back() {
    setScreen('profile');
    setDir('back');
    setScreenKey((k) => k + 1);
  }
  const cls = `screen${dir === 'back' ? ' back' : ''}`;
  const signedOn = (at: string) => fmtYmd(localDateOf(at, tz));

  return screen === 'contract' && reading ? renderContract(reading) : renderProfile();

  // ---------- profile ----------
  function renderProfile() {
    const p = profile && profile !== 'error' ? profile : null;
    return (
      <div key={screenKey} className={`${cls} profile-screen`}>
        <div className="topbar" style={{ padding: '0 24px' }}><h1 className="serif" style={{ fontSize: 24, fontWeight: 700 }}>會員檔案</h1></div>
        <div className="scroll stagger profile-list" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10, padding: '6px 20px calc(110px + var(--sab))' }}>
          {profile === null && [150, 210].map((h, i) => <div key={i} className="skeleton" style={{ height: h, borderRadius: 28 }} />)}
          {profile === 'error' && (
            <div className="profile-error" style={{ padding: '22px 20px', borderRadius: 24, background: 'var(--card)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
              <span className="muted" style={{ fontSize: 14 }}>會員資料暫時無法載入</span>
              <button className="press" onClick={() => { setProfile(null); void load(); }} style={{ height: 44, padding: '0 22px', borderRadius: 999, background: 'var(--soft)', color: 'var(--accentDeep)', fontWeight: 500 }}>重新整理</button>
            </div>
          )}
          {p && renderIdCard(p)}
          {p && renderContracts(p)}
          {wallets.length > 0 && (
            <section className="profile-wallets" aria-label="點數">
              <h2 className="profile-label">點數</h2>
              {wallets.map((w, i) => {
                const price = w.plan ? priceLabel(w.plan.price, w.plan.name) : null;
                return (
                  <div key={w.id} className="profile-row" style={{ borderRadius: groupRadius(i, wallets.length) }}>
                    <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <span style={{ fontSize: 16, fontWeight: 500 }}>{w.name}</span>
                      <span className="muted" style={{ fontSize: 13, lineHeight: 1.5 }}>{w.plan ? `${w.plan.name}${price ? ` ${price}` : ''} · ` : ''}{signedOn(w.expiresAt)} 到期</span>
                    </span>
                    <span className="serif" style={{ fontSize: 22, fontWeight: 700 }}>{w.balance}<span className="muted" style={{ fontSize: 13, fontWeight: 400, marginLeft: 3 }}>點</span></span>
                  </div>
                );
              })}
            </section>
          )}
          <section className="profile-prefs" aria-label="偏好設定">
            <h2 className="profile-label">偏好設定</h2>
            {prefs.map((r, i) => (
              <div key={i} style={{ borderRadius: groupRadius(i, prefs.length), overflow: 'hidden' }}>{r}</div>
            ))}
          </section>
        </div>
      </div>
    );
  }

  function renderIdCard(p: Profile) {
    const m = p.member;
    return (
      <div className="member-id-card">
        <span className="member-id-mark" aria-hidden="true" />
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <span className="member-id-avatar serif" aria-hidden="true">{m.name.slice(0, 1)}</span>
          <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
            <span className="serif" style={{ fontSize: 22, fontWeight: 700 }}>{m.name}</span>
            <span style={{ fontSize: 13, opacity: 0.75 }}>{maskPhone(m.phone)}</span>
          </span>
          <span className={`member-id-status${m.status === 'ACTIVE' ? '' : ' off'}`}>{m.status === 'ACTIVE' ? '有效會員' : '已停權'}</span>
        </div>
        <dl className="member-id-fields">
          <div><dt>會員編號</dt><dd>{m.id.slice(0, 8).toUpperCase()}</dd></div>
          <div><dt>入會日期</dt><dd>{signedOn(m.joinedAt)}</dd></div>
          <div><dt>所屬分館</dt><dd>{branchName || '—'}</dd></div>
        </dl>
      </div>
    );
  }

  function renderContracts(p: Profile) {
    const rows: ReactNode[] = p.memberships.map((m) => {
      const price = priceLabel(m.plan.monthlyPrice, m.plan.name, ' / 月');
      const period = m.contractEnd ? `${fmtYmd(m.contractStart)} – ${fmtYmd(m.contractEnd)}` : `${fmtYmd(m.contractStart)} 起・無綁約`;
      const facts: [string, string][] = [
        ['合約期間', period],
        ['繳費方式', m.billingMode === 'RECURRING' ? '信用卡定期扣款' : '每月自行繳費'],
        ...(m.paidThrough ? ([['已繳至', fmtYmd(m.paidThrough)]] as [string, string][]) : []),
        ...(price ? ([['月費', price]] as [string, string][]) : []),
      ];
      return (
        <div key={m.id} className="contract-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="serif" style={{ flex: 1, fontSize: 18, fontWeight: 700 }}>{m.plan.name}</span>
            <span className={`contract-status${m.status === 'ACTIVE' ? '' : ' off'}`}>{STATUS[m.status]}</span>
          </div>
          <dl className="contract-facts">
            {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
          {m.contract ? (
            <button
              className="press contract-open"
              onClick={() => open({ terms: m.contract!, heading: m.plan.name, signedAt: m.signedAt, newerVersion: m.newerVersion, general: false, signedCopy: m.signedCopy })}
            >
              <IconContract size={20} />
              <span style={{ flex: 1, textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 1 }}>
                <span style={{ fontSize: 15, fontWeight: 600 }}>合約內容</span>
                <span className="muted" style={{ fontSize: 12 }}>第 {m.contract.version} 版 · {m.signedAt ? `${signedOn(m.signedAt)} 簽署` : '方案現行條款'}</span>
              </span>
              <IconChevron />
            </button>
          ) : (
            <span className="muted" style={{ fontSize: 13 }}>店家尚未提供此方案的合約內容</span>
          )}
        </div>
      );
    });
    return (
      <section className="profile-contracts" aria-label="我的合約">
        <h2 className="profile-label">我的合約</h2>
        {rows.length === 0 && <div className="profile-row muted" style={{ borderRadius: 24, fontSize: 14 }}>目前沒有月費方案</div>}
        {rows}
        {p.general && (
          <button className="press profile-row contract-rules" onClick={() => open({ terms: p.general!, heading: '會員規章', signedAt: null, newerVersion: null, general: true })} style={{ borderRadius: 24, width: '100%', textAlign: 'left' }}>
            <IconContract size={20} />
            <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
              <span style={{ fontSize: 16, fontWeight: 500 }}>會員規章</span>
              <span className="muted" style={{ fontSize: 12 }}>第 {p.general.version} 版 · {signedOn(p.general.publishedAt)} 公告</span>
            </span>
            <IconChevron />
          </button>
        )}
      </section>
    );
  }

  // ---------- contract reader ----------
  function renderContract(r: Reading) {
    const t = r.terms;
    const clauses = t.body.split(/\n{2,}/).map((block) => {
      const [first, ...rest] = block.split('\n');
      return rest.length ? { heading: first, text: rest.join('\n') } : { heading: null, text: first };
    });
    return (
      <div key={screenKey} className={`${cls} contract-screen`}>
        <div className="topbar" style={{ justifyContent: 'flex-start', gap: 12, padding: '0 20px' }}>
          <BackBtn onClick={back} />
          <h1 className="serif" style={{ fontSize: 22, fontWeight: 700 }}>{r.general ? '會員規章' : '合約內容'}</h1>
        </div>
        <div className="scroll contract-reader" style={{ flex: 1, minHeight: 0, padding: '6px 20px calc(40px + var(--sab))' }}>
          <header className="contract-head">
            <span className="muted" style={{ fontSize: 12, letterSpacing: '.12em' }}>{r.heading}</span>
            <h2 className="serif" style={{ fontSize: 20, fontWeight: 700, lineHeight: 1.45 }}>{t.title}</h2>
            <div className="contract-meta">
              <span>第 {t.version} 版</span>
              <span>{signedOn(t.publishedAt)} {r.general ? '公告' : '發布'}</span>
              {r.signedAt && <span>{signedOn(r.signedAt)} 簽署</span>}
            </div>
          </header>
          {r.newerVersion && (
            <p className="contract-note">店家之後已發布第 {r.newerVersion} 版，僅適用於新簽約的會員；您的合約以此第 {t.version} 版為準。</p>
          )}
          {!r.general && !r.signedAt && <p className="contract-note">此為方案現行條款；您的簽署紀錄請洽櫃台確認。</p>}
          <article className="contract-body">
            {clauses.map((c, i) => (
              <section key={i}>
                {c.heading && <h3>{c.heading}</h3>}
                <p>{c.text}</p>
              </section>
            ))}
          </article>
          {r.signedCopy && <section aria-label="簽署副本" style={{ marginTop: 24 }}>
            <h3>本人簽名 · {r.signedCopy.signerName}</h3>
            <div style={{ maxWidth: 520, color: 'var(--text)', background: 'var(--card)', borderRadius: 18, padding: 12 }}><SignatureDrawing strokes={r.signedCopy.signature} /></div>
            <ContractDownloads title={t.title} body={t.body} signed={r.signedCopy} />
            <p className="muted" style={{ fontSize: 12 }}>合約與簽名保存於同一筆簽約紀錄；下載的 HTML 合約可由瀏覽器列印或另存 PDF。</p>
          </section>}
        </div>
      </div>
    );
  }
}
