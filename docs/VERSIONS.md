# 版本紀錄

`main` 是唯一持續開發的版本。舊版本保存在 `archive/*` 分支與 tag，只供查閱與比對，不要在上面開發。

| 版本 | 位置 | 時間 | 內容 | 線上展示 |
|---|---|---|---|---|
| **主線（最新）** | `main` | 2026-10-09 起 | 會員、櫃台、銷售、主管、教練全部角色；後端 56 張資料表、16 個 migration | 前端：athens-saas-v1009-standalone（後端尚未上線） |
| 10/11 快照 v1 | tag `v1-snapshot-1011`；分支 `archive/v1-snapshot-1011` | 2026-10-11 | 會員端＋櫃台 | athens-customer-front-end-v1（合成唯讀資料） |
| 10/15 客戶展示版 | tag `customer-demo-1015`；分支 `archive/customer-demo-1015` | 2026-10-15 | 會員、櫃台、銷售、主管；展示模式 `/api/demo` | athens-customer-front-end-1（展示模式） |
| v1 開場動畫 | 分支 `archive/v1-preview-anim` | 2026-10-16 | 10/11 開場動畫匯出的單一靜態頁 | v1-preview-anim |
| Claude 網頁版櫃台後台（未採用） | 分支 `archive/staff-admin-ui-claude-1010` | 2026-10-10 | 另一版 `/staff` 後台與營收報表，從 10/10 分出、未併回主線 | 無 |
| v0 部署修正（未採用） | 分支 `archive/v0-fix-deployment-build` | 2026-10-10 | v0 自動產生的空專案部署修正 | 無 |

## 各版本補充

### 10/11 快照 v1
- tag `v1-snapshot-1011` 指向部署當時的原始 commit。
- 分支 `archive/v1-snapshot-1011` 多一筆之後的修改：開場文字改為「雅典體態美學所 / ATHENS / PILATES · FITNESS · RECOVERY」、本機預覽用的 `/snapshot-api` 轉接，以及部署紀錄 `VERCEL_V1_DEPLOYMENT.json`。這組字體修改**還沒做完畫面比對**。
- 這版的後端是 10/11 由另一個 agent 工作階段產生，歷史和主線分開。

### 10/15 客戶展示版
- 從 Vercel 部署（2026-10-15，開場動畫改版前）還原，95 個前端檔案與線上版逐一比對一致，見 `CUSTOMER_V1_SNAPSHOT.json`。
- 資料夾內的 `apps/api` 停在 10/11，**與前端不同步**；線上實際使用前端內建的 `/api/demo` 假資料。

### v1 開場動畫
- 由 `build.mjs` 從 10/11 快照的 `Splash.tsx` 匯出成靜態 HTML，字型自帶。
- `build.mjs` 內寫死原作者電腦的路徑，要重建需先改路徑。
- `design-qa.md` 結論為 blocked：字體更新後的畫面比對與重新發布尚未完成。

## 共通架構

- pnpm monorepo：`apps/api`（NestJS 11、Prisma 6.19、PostgreSQL 16）與 `apps/web`（Next.js 15.5、React 19、three.js）。
- 多品牌（tenant）：每張表都有 `tenant_id`，示範資料包含「體態美學所」與「瑜伽館」兩個品牌。
- 登入仍是開發用 header stub，金流尚未串接，正式上線前需補上。
