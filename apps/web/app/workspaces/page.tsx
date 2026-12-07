import "../sales/sales.css";
import "../sales/member-workspace.css";
export const metadata = { title: "雅典健身｜選擇工作區" };
export default function Page() {
  return (
    <main className="sal-app sal-entry">
      <span className="sal-entry-mark">
        <span className="brand-mark" role="img" aria-label="Athens Fitness" />
      </span>
      <p className="sal-eyebrow">ATHENS · TEAM WORKSPACE</p>
      <h1>每個角色，都有專屬工作區。</h1>
      <p>為會員服務，也讓團隊協作更從容。</p>
      <div className="sal-entry-grid">
        <a href="/sales">
          <span>01 · SALES</span>
          <h2>銷售專員</h2>
          <p>
            方案介紹・手寫簽約
            <br />
            名單追蹤・TO 申請
          </p>
          <b>進入工作區 →</b>
        </a>
        <a href="/manager">
          <span>02 · MANAGER</span>
          <h2>主管</h2>
          <p>
            館內營運監測
            <br />
            TO 審核・團隊客戶
          </p>
          <b>進入工作區 →</b>
        </a>
        <a href="/staff">
          <span>03 · FRONT DESK</span>
          <h2>櫃台</h2>
          <p>
            課程與入館管理
            <br />
            會員服務・收款作業
          </p>
          <b>進入工作區 →</b>
        </a>
        <a href="/coach">
          <span>04 · COACH</span>
          <h2>教練</h2>
          <p>授課行事曆・學員資料<br />課程紀錄・每月課費</p>
          <b>進入工作區 →</b>
        </a>
      </div>
      {process.env.NODE_ENV !== "production" && (
        <small>本機示範入口，沿用開發用身份驗證；不代表正式登入系統。</small>
      )}
      <a href="/">返回會員首頁 ↗</a>
    </main>
  );
}
