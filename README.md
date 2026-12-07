# 雅典健身 SaaS（第一個切片）

多品牌（tenant）健身房營運 SaaS 的第一個可執行切片：資料模型、租戶隔離、**預約／取消／停課**核心流程，
以及在真實 PostgreSQL 上跑的整合測試（含 200 人搶 20 位的併發測試），和會員端行動版網頁（Web MVP）。

> 本切片**不含**：金流（只留 `PaymentProvider` 介面，預設將接土地銀行）、通知、後台 UI。

> **一起開發**：環境設定、分支與 PR 規則請看 [CONTRIBUTING.md](CONTRIBUTING.md)；各版本與封存分支請看 [docs/VERSIONS.md](docs/VERSIONS.md)。

## 內容一覽

```
athens-gym-saas/
├── apps/
│   ├── api/                 NestJS + Prisma + PostgreSQL
│   │   ├── prisma/
│   │   │   ├── schema.prisma        資料模型（全部資料表都有 tenant_id）
│   │   │   ├── migrations/          已提交的 migration（含 CHECK / partial unique index）
│   │   │   └── seed.ts              兩個品牌的示範資料
│   │   ├── src/
│   │   │   ├── common/              租戶 middleware、會員/員工驗證 stub、錯誤碼、時區工具
│   │   │   ├── prisma/              PrismaService + 租戶防護 extension
│   │   │   ├── booking/             預約、取消、停課、核銷（交易與併發控制都在這）
│   │   │   ├── sessions/            可預約課表、排課
│   │   │   ├── coaches/             指定時段可選教練、分館教練列表
│   │   │   ├── catalog/             課程類別、分館資訊（含有效設定）
│   │   │   ├── members/             會員摘要（本月額度）、我的預約
│   │   │   ├── settings/            tenant 設定 + 分館覆寫
│   │   │   ├── payment/             PaymentProvider 介面 stub
│   │   │   └── api.controller.ts    REST 端點
│   │   └── test/                    整合測試（Jest，連真實 Postgres）
│   └── web/                 Next.js（App Router）會員端行動版網頁
│       └── app/
│           ├── page.tsx             讀取網址參數 / 環境變數後載入 App
│           ├── globals.css          品牌色票（淺色/深色）、字型、動畫
│           └── member/              MemberApp（各畫面）、API client、錯誤訊息、日期工具
└── README.md
```

### 資料模型重點

| 範圍 | 資料表 |
|---|---|
| 組織 | `tenant_group`（集團，選填，目前未使用）、`tenant`、`branch`、`tenant_settings`、`branch_settings`、`role`、`staff`、`staff_branch` |
| 教練／場地 | `coach`（`type`：`STAFF` 館內常駐／`FREELANCE` 自由教練）、`coach_branch`、`coach_course_category`（可教類別）、`coach_shift`（值班）、`room`（`tier`：`OPEN`／`VIP`，`capacity`） |
| 課程 | `course_category`、`course`（`GROUP`／`PRIVATE`）、`course_price`（課程 × 教室等級）、`session`（`capacity`、`booked_count`、`min_size`、`status`、`series_id`、`publish_at`、`booking_open_at`） |
| 會員／儲值 | `member`（手機在同一 tenant 內唯一）、`ticket_type`（點數種類，可限定類別）、`ticket_plan`（規格書中的 *plan*：販售的點數方案）、`member_wallet`（餘額、到期日）、`wallet_transaction`（點數異動帳） |
| 月費方案 | `pass_plan`（月費、綁約月數、預設 `billing_mode`）、`plan_entitlement`（方案 × 類別 × 每月堂數，`per_month` 為 NULL = 無限）、`plan_addon`／`membership_addon`（自由配加購）、`membership`（合約起訖、狀態、實際 `billing_mode`、`paid_through`）、`membership_usage`（每月額度計數） |
| 預約／營收 | `booking`（付款來源 wallet 或 membership、`idempotency_key` 在 tenant 內唯一、`cancelled_at`）、`redemption`（核銷，營收在此認列） |

`billing_mode`：`RECURRING`（綁卡自動扣款）／`MANUAL`（每月自行繳費）。本切片不做扣款，只用 `paid_through` 判斷「本月是否已繳」。

## 本機執行

需求：Node 22、pnpm 10、PostgreSQL 16（本機安裝或任何可連線的 PG 皆可，不依賴 Docker）。

```bash
pnpm install

# 1. 準備資料庫連線
cp apps/api/.env.example apps/api/.env      # 修改 DATABASE_URL / TEST_DATABASE_URL
cp apps/web/.env.example apps/web/.env.local  # NEXT_PUBLIC_API_URL 與預設 tenant/branch/member

# 2. 建立資料表並寫入示範資料（seed 會清空所有資料表，僅供開發）
pnpm db:migrate
pnpm db:seed          # 會印出兩個品牌的 tenant / branch / member id 與網頁網址

# 3. 啟動
pnpm dev:api          # http://localhost:3001
pnpm dev:web          # http://localhost:3000/?tenant=…&branch=…&member=…
```

連接埠與 CORS：

- API 用 `PORT`（預設 3001），並只允許 `WEB_ORIGIN`（預設 `http://localhost:3000`）跨來源呼叫。
- 網頁的 `dev`／`start` 直接用 `next dev`／`next start`，所以 `PORT` 也能改網頁的連接埠；換埠時記得同步 `WEB_ORIGIN`，以及網頁的 `NEXT_PUBLIC_API_URL`（`NEXT_PUBLIC_*` 在 `next build` 時就寫進程式，正式建置後要改需重新 build）。

```bash
# 例：API 在 3011、網頁在 3100
PORT=3011 WEB_ORIGIN=http://localhost:3100 pnpm dev:api
PORT=3100 NEXT_PUBLIC_API_URL=http://localhost:3011 pnpm dev:web
```

## 會員端網頁（apps/web）

依核准的設計稿（Material 3 Expressive 風格、品牌色票、Noto Serif TC 標題 + Noto Sans TC 內文）實作的行動版網頁，桌機上置中顯示、最寬 440px。

- **品牌／分館／會員**從網址帶入：`/?tenant=<tenantId>&branch=<branchId>&member=<memberId>`；沒帶時改用
  `NEXT_PUBLIC_TENANT_ID`、`NEXT_PUBLIC_BRANCH_ID`、`NEXT_PUBLIC_MEMBER_ID`（`.env.example` 預設為 seed 的體態美學所）。`member` 目前就是驗證 stub（之後換成手機 OTP 登入）。
- **淺色／深色**預設跟隨系統（`prefers-color-scheme`），可在「設定」手動切換並記在 localStorage（`athens.theme`），也可以改回跟隨系統。動畫在 `prefers-reduced-motion` 時關閉。
- **流程**：首頁（會員方案卡：本月剩餘堂數、點數；本週精選課程；立即預約／團課預約／我的預約）→ 預約方式（依據教練／依據時間）→ 日期（今天起依分館設定的可預約天數，沒有課的日期不可選）→ 時段（當天實際課程，額滿／未開放／已預約的時段停用）→ 確認（依類別分頁、教練卡片、時間／課程／場館／扣抵方式，滑動或點按確定預約）→ 預約成功 → 我的預約（即將到來＋歷史紀錄，取消有確認視窗，超過取消期限的按鈕停用）。
- **扣抵方式**在確認頁就先顯示：優先使用有額度、已繳費、在合約期內的月費方案，否則用適用的點數；都不行就不能送出並說明原因。伺服器仍會在交易內重新檢查。
- **預約請求**帶 `Idempotency-Key`：同一堂課的同一次預約意圖共用一把 key，網路錯誤重試不會重複扣款；收到明確錯誤後才換新 key。
- API 錯誤碼（`SESSION_FULL`、`NO_ENTITLEMENT`、`QUOTA_EXHAUSTED`、`BOOKING_NOT_OPEN`、`CANCEL_DEADLINE_PASSED`…）都轉成繁體中文提示。
- 收藏的教練存在 localStorage（依 tenant 分開）；首頁右下的咖啡按鈕是「館內點餐」，第二階段才開放，目前只顯示提示。
- 價格若為暫定值（名稱含「（暫定）」），畫面上顯示價格時一律加註「（暫定價）」。

若手邊沒有 PostgreSQL，可用 PG 16 binaries 起一個臨時 cluster（不可用 root 執行）：

```bash
initdb -D /path/to/pgdata -U postgres --auth=trust
pg_ctl -D /path/to/pgdata -o "-p 5432 -c max_connections=300" -l pg.log start
```

### 示範資料（seed）

| 品牌 | 類別 | 月費方案 |
|---|---|---|
| **體態美學所** | 動態團課、HYROX | `888 一年約`：動態團課 6 堂/月 + HYROX **無限**；`1088 無綁約`：動態團課 4 堂/月；`自由配（暫定）` NT$1,288/月：動態團課無限（基本）+ 加購 HYROX（暫定 NT$300/月、4 堂） |
| **瑜伽館** | 墊上瑜伽（每堂容量 7–10）、器械團課、1對1 皮拉提斯（一般／VIP 教室分價） | `888 一年約`：墊上瑜伽 6 + 器械團課 1 堂/月；`1088 無綁約`：墊上瑜伽 4 堂/月；`自由配（暫定）` NT$1,288/月：墊上瑜伽無限（**假設**）+ 加購器械團課（暫定 NT$400/月、4 堂）；1對1 皮拉提斯 一般 NT$1,800／VIP NT$2,200（暫定） |

尚未拍板的價格（自由配月費與加購價、點數方案價〔團課 10 堂 NT$3,000、1對1 皮拉提斯 10 堂 NT$16,000〕、1對1 一般/VIP 價格）先填入**暫定值**：方案／點數方案名稱加上「（暫定）」，`seed.ts` 該行註記 `// 暫定`，會員端畫面顯示這些價格時也會標示「（暫定價）」。正式價格確定後只要改 seed／後台資料即可。
瑜伽館示範了分館設定覆寫（`booking_open_days = 3`）。兩個品牌的會員刻意使用同一支手機號碼，證明會員只在 tenant 內唯一、不互通。

### REST 端點

所有請求都要帶 `X-Tenant-Id`。會員端點另需 `X-Member-Id`、員工端點需 `X-Staff-Id`（**驗證 stub**，之後換成 OTP/JWT）。

| 方法 | 路徑 | 說明 |
|---|---|---|
| GET | `/course-categories` | 品牌的課程類別（會員端分類分頁） |
| GET | `/branches/:branchId` | 分館名稱、品牌名稱與有效設定（可預約天數、取消截止時數、時區） |
| GET | `/branches/:branchId/sessions[?date=YYYY-MM-DD]` | 可預約（已發布、未開始、未停課）的課程；帶 `date` 時只回傳分館時區該日的課 |
| GET | `/branches/:branchId/coaches[?categoryId=]` | 分館在職教練與可教類別 |
| GET | `/branches/:branchId/available-coaches?startAt=&minutes=&categoryId=` | 該時段有值班、且沒有其他課程衝突（可選：具該類別資格）的教練 |
| GET | `/me` | 會員本人資料、可用點數、有效月費方案、已預約 |
| GET | `/me/summary[?branchId=]` | 會員首頁摘要：有效方案與**本月**各類別已用／剩餘堂數（含有效加購）、可用點數、即將到來的預約數 |
| GET | `/me/bookings` | 我的預約：`upcoming`（含取消截止時間與是否可取消）與 `history`（最近 30 筆） |
| POST | `/bookings`（header `Idempotency-Key`） | 預約：body `{ sessionId, paymentSource: "WALLET"\|"MEMBERSHIP", walletId?, membershipId? }`；首次 201，重送同 key 回 200 + `Idempotent-Replayed: true` |
| POST | `/bookings/:id/cancel` | 會員取消（截止時間前才可，退位置與點數/額度） |
| GET | `/admin/me` | 員工本人：姓名、角色與權限、所屬分館（店內頁 `/staff` 使用） |
| GET | `/admin/branches/:branchId/sessions[?date=]` | 店內：某日（預設今天）的所有課程（含停課）與預約名單 |
| POST | `/admin/sessions` | 排課；`publish_at`、`booking_open_at` 依 tenant/分館設定計算，並檢查教練/教室時段衝突 |
| POST | `/admin/sessions/:id/cancel` | 停課：所有預約取消並退還 |
| POST | `/admin/bookings/:id/redeem` | 核銷：寫入 `redemption`，營收於此認列 |
| GET | `/branches/:branchId/menu` | 館內點餐菜單（售完的品項 `available: false`）與目前可選的取餐時段 `pickup.slots` |
| GET | `/me/orders` | 我的點餐：`upcoming`（待取餐）與 `history` |
| POST | `/orders`（header `Idempotency-Key`） | 預約取餐：body `{ branchId, pickupAt, items: [{ menuItemId, qty }], note? }`；價格以下單當下的菜單為準並存入訂單明細，取餐時於櫃台付款 |
| POST | `/orders/:id/cancel` | 會員取消點餐（取餐前 15 分鐘前、尚未製作才可） |
| GET | `/admin/branches/:branchId/orders[?date=]` | 櫃台：某日要取餐的訂單（含會員姓名電話） |
| POST | `/admin/orders/:id/ready`、`/admin/orders/:id/pick-up` | 櫃台：製作完成／已取餐 |
| GET | `/me/profile` | 會員檔案：基本資料、每個方案適用的合約（有簽署紀錄時為簽署當時的版本，`newerVersion` 表示之後已有新版）、會員規章 |
| GET | `/admin/contracts` | 合約設定：會員規章與各方案目前的合約、版本紀錄與簽署人數；`canEdit` 表示此員工可否發布 |
| GET | `/admin/contracts/:id` | 某一版合約全文（查看舊版） |
| POST | `/admin/contracts` | 發布新版合約：body `{ passPlanId \| null, title, body }`（`null` = 會員規章），版本號自動 +1、舊版不會被修改；需角色權限 `*` 或 `contracts.manage` |

錯誤回應格式：`{ statusCode, code, message }`，`code` 例如 `SESSION_FULL`、`INSUFFICIENT_CREDIT`、`QUOTA_EXHAUSTED`、`MEMBERSHIP_UNPAID`、`CANCEL_DEADLINE_PASSED`、`ALREADY_BOOKED`、`IDEMPOTENCY_KEY_REUSED`、`FORBIDDEN`、`CONTRACT_VERSION_CONFLICT`。

## 執行測試

測試直接連 `TEST_DATABASE_URL` 指向的**真實 PostgreSQL**。測試開始前會執行 `prisma migrate deploy`（非破壞性，資料庫不存在會自動建立）。
每個測試都建立自己獨立的 tenant（隨機 UUID），因此不需要清空資料庫，重跑也互不干擾。

```bash
# apps/api/.env 內設定 TEST_DATABASE_URL，例如
# TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:5432/athens_test?connection_limit=40&pool_timeout=30"
pnpm test
```

測試涵蓋：

- `tenant-isolation`：A 品牌讀不到、訂不到、取消不了 B 品牌的課；會員/員工身分綁定 tenant；不能用他牌錢包付款；Prisma 防護會擋下沒帶 `tenantId` 的查詢。
- `booking`：點數扣款、重複預約、idempotency 重送與誤用、空/過期/類別不符錢包、預約時窗、停權會員、月額度用完、無限類別不扣但仍檢查狀態與繳費、加購 fallback、截止前/後取消、分館覆寫、停課全退、核銷。
- `concurrency`：200 位不同會員同時搶 20 位 → 恰好 20 成功、`booked_count = 20`、無負餘額；同會員同 key 連點 10 次 → 1 筆預約、扣 1 點；同會員不同 key 連點 → 1 筆；月額度 3 堂、同時訂 10 堂 → 恰好 3 堂。
- `coaches`：只列出值班涵蓋整個時段、且沒有衝突課程、（可選）有類別資格的教練。
- `member-app`：會員端讀取端點：類別、分館設定（含分館覆寫）、分館教練、依分館時區篩選單日課程（含跨 UTC 日界）、本月額度摘要（含加購、無限）、我的預約（即將到來／歷史、取消期限），以及跨 tenant／跨會員都讀不到。

## 設計說明

### 併發：搶課不超賣、不重複扣款

預約在**單一交易**（READ COMMITTED）內完成，順序刻意安排：

1. **檢查**：課程已發布、未停課、已開放預約、尚未開始；會員狀態為 ACTIVE。
2. **先寫入 booking 列以佔用 idempotency key**。`(tenant_id, idempotency_key)` 有唯一索引：同一個 key 的並行請求會卡在這個 INSERT，等第一筆 commit 後拿到唯一鍵衝突 → 交易回滾 → 讀回既有預約並回 200（replay）。若第一筆失敗回滾，下一筆會正常繼續。另有 partial unique index `(session_id, member_id) WHERE status='BOOKED'`，同會員換不同 key 也只會有一筆有效預約。
3. **條件式 UPDATE 佔位**：
   ```sql
   UPDATE session SET booked_count = booked_count + 1
   WHERE id = $1 AND tenant_id = $2 AND status = 'NORMAL' AND booked_count < capacity
   RETURNING booked_count
   ```
   這列的 row lock 讓搶課的交易在同一列上排隊；PostgreSQL 在 READ COMMITTED 下會於取得鎖後**重新評估 WHERE**，所以第 21 個人一定拿到 0 列 → `SESSION_FULL`。不需要 SELECT … FOR UPDATE，也沒有「先讀再寫」的競態。
4. **條件式扣款**：
   - 點數：`UPDATE member_wallet SET balance = balance - 1 WHERE … AND balance > 0 AND expires_at > now() AND expires_at >= 上課時間`（並檢查點數類別）。
   - 月費：先檢查方案 ACTIVE、合約涵蓋上課日、`paid_through >= 上課日`；再依序嘗試基本權益、有效加購。有上限者以 `INSERT … ON CONFLICT DO NOTHING` 建立當月計數列，再 `UPDATE membership_usage SET used = used + 1 WHERE … AND used < quota`。`per_month` 為 NULL（無限）則不扣，但前面的狀態/繳費檢查照做。
   - 一次預約恰好扣一點／一堂。
5. 任一步失敗就丟例外，**整筆交易回滾**（含已佔的位置）。

資料庫層的最後防線（migration `integrity_constraints`）：`CHECK (booked_count BETWEEN 0 AND capacity)`、`CHECK (balance >= 0)`、`CHECK (used BETWEEN 0 AND quota)`。即使程式有 bug，也只會變成錯誤而不會超賣或負餘額（測試期間曾刻意拿掉 `booked_count < capacity` 條件驗證：仍然只有 20 筆成功，其餘被 CHECK 擋下）。

取消：以 `UPDATE booking … WHERE status='BOOKED'` 做狀態轉換，只有轉換成功的那一次才退位、退點／退額度，所以重複取消不會重複退款。
停課：先鎖住並更新 session 為 `CANCELLED`（正在進行中的預約交易會先完成，之後的請求看到已停課），再把所有 BOOKED 預約改成 CANCELLED 並逐筆退還。

500 人同時在線的考量：熱點只在單一 session 列，每筆交易持鎖時間是幾個毫秒；Prisma 連線池（`connection_limit`）與 `maxWait/timeout`（30 秒）設定足以排隊。若日後要更高峰值，可在前面加 Redis 預扣/排隊，但資料庫的條件式 UPDATE 仍是正確性的依據。

### 租戶隔離

- **每張表都有 `tenant_id`**；分館層級的表另有 `branch_id`，並用複合外鍵 `(tenant_id, branch_id) → branch(tenant_id, id)`，資料庫層就不可能把 A 品牌的教室掛到 B 品牌分館。
- **每個請求解析 tenant**：`TenantMiddleware` 讀 `X-Tenant-Id`（之後可改為子網域/JWT claim），驗證存在後放進 request。
- **身分綁定 tenant**：會員/員工驗證 stub 以 `(id, tenant_id)` 查詢，B 品牌會員帶 A 品牌 header 會得到 401。
- **每個查詢都帶 tenant**：服務層所有 Prisma 查詢都以 `tenantId` 篩選；raw SQL 一律寫明 `tenant_id = $tenantId`。
- **防呆**：`tenant-guard` Prisma extension 對所有租戶資料表的查詢/更新/刪除檢查 `where.tenantId`、對新增檢查 `data.tenantId`，漏寫就直接丟 `TenantScopeViolation`，在測試期間就會爆出來。
- 讀不到別人的資源時一律回 404（不洩漏「存在但無權限」）。
- 後續可加強：PostgreSQL Row-Level Security（`SET LOCAL app.tenant_id` + policy）作為第二道防線。

### 其他規則

- **設定**：`tenant_settings`（預設：開放預約 7 天前、發布 30 天前、取消截止 12 小時前、時區 Asia/Taipei），`branch_settings` 欄位為 NULL 即沿用 tenant 設定。`publish_at`／`booking_open_at` 在排課時計算並存在 session 上。
- **月額度**：以分館時區的「上課日所在月份」（`YYYY-MM`）計數，月底未用完即失效、不遞延（新月份是新的一列）。
- **教練**：會員只看得到該時段有值班、且當下沒有其他課的教練（`/available-coaches`）。
- **營收認列**：購買時不認列；`redemption`（核銷）時認列，點數以 `member_wallet.unit_value` 計價。
- **集團**：`tenant.group_id` 可為 NULL，供日後連結品牌；目前兩個品牌不共用會員與儲值。

## 已知缺口／假設

- 驗證仍是 header stub，尚無正式登入。新銷售工作區在後端檢查 `sales.workspace`／`sales.approve`、分館與名單負責人；這不能取代正式的登入憑證驗證，正式部署前必須換成 session／JWT 並移除示範身份入口。
- 私人課（1對1 / 1對多）目前只有「可選教練」查詢與 `course_price` 資料；「會員選教練＋教室後建立私人課並付款」流程尚未實作。
- 月費方案的單堂營收分攤規則未定，核銷時 `amount` 為 NULL。
- 自由配月費與加購價格／堂數、點數方案價、1對1 價格皆為**暫定值**（見示範資料）；瑜伽館自由配的基本無限類別（墊上瑜伽）為假設。`course_price`（1對1 一般/VIP）沒有名稱欄位，暫定標記只在 seed 註解；會員端目前也不顯示這些價格。
- 會員端「依教練」的確認頁以**該時段實際開課的課程與其教練**為準：`/available-coaches` 會排除當下已有課的教練，是給之後「私人課選教練」用的，和團課的授課教練互斥，所以團課流程沒有用它；私人課（選教練＋教室再付款）流程尚未實作。
- 設計稿確認頁的「備註」欄位沒有對應的資料欄位，暫不提供；「課前提醒」開關只記在瀏覽器，推播尚未實作；「館內點餐」為第二階段；首頁搜尋列的麥克風圖示僅為裝飾。
- 金流、自動扣款、`paid_through` 的更新流程不在本切片範圍。

## 銷售與主管工作區（5008）

### 共用導覽與搜尋元件

導覽採用 `PillNavContent.tsx` 與 `pill-nav.css`：Sales／主管以橫向膠囊呈現，Staff 保留分組側欄。借用圓形底色上升、文字交替與輕微 logo 回饋的概念，沿用雅典色票與既有路由，不引入 GSAP／React Router，也不新增對客頁的內部入口。hover 僅限精準指標，鍵盤焦點與當前頁保持清楚標示，減少動態效果設定會停用過場；原本雙擊 logo 後滑動的機制不變。

全站現有下拉選單統一使用 `apps/web/app/components/SearchSelect.tsx`：保留原本的 `option`／`optgroup`、資料 ID、受控或非受控值、FormData、required、disabled 與表單重設行為，畫面不使用瀏覽器原生下拉面板。涵蓋 staff 排課／代約／角色／商品及 sales、主管與對客簽約頁；會員端原本的卡片、日期、時段按鈕維持不變。新增下拉選單也應使用此元件。

支援中文片段、非連續文字、姓名＋電話多詞、全半形／大小寫、有限的英文拼字容錯。只允許選取已有選項，不將搜尋文字寫入正式欄位。選單使用全域品牌色票，包含深色主題；支援方向鍵、Enter、Escape、Tab、中文輸入法、防裁切浮層與行動裝置可視高度。查詢不擴大後端資料權限。

搜尋測試：在 `apps/web` 執行 `../api/node_modules/.bin/ts-node --compiler-options '{"module":"CommonJS","moduleResolution":"node","esModuleInterop":true}' app/components/selectSearch.test.ts`。

- 銷售對客頁：<http://localhost:5008/sales>；內部作業：<http://localhost:5008/sales/internal>
- 主管對客頁：<http://localhost:5008/manager/presentation>；內部作業：<http://localhost:5008/manager>
- 獨立入口總覽：<http://localhost:5008/workspaces>

使用平板橫式雙欄／卡片配置。對客頁僅顯示品牌、方案與合約，不顯示內部入口或區域名稱。先於 400 毫秒內連點兩下頁首 A 標誌，再於 4.3 秒內開始滑動 header：不論在對客頁或內部頁，向左、向右皆切換至另一頁，進出場方向跟隨實際手勢；逾時須重新連點兩下。支援觸控、滑鼠拖曳與觸控板水平捲動，鍵盤使用者可連續啟用標誌兩次後使用左右方向鍵。垂直捲動不切頁，短距離手勢回彈，尊重減少動態效果設定。翻頁露出的區域顯示奶茶咖啡色 A logo 過渡底圖，不再露出純白間隙。

兩區為獨立路由；同分頁切換時保留方案、名單、優惠、簽署人與手寫筆跡，只存在記憶體，不寫入 localStorage，重新整理即清除未提交草稿。其他未儲存表單會先確認離開。內部作業提供名單、服務客戶、續約追蹤、TO 申請及收件夾；主管另有館內數據與 TO 審核。隱藏手勢並非權限機制，所有讀寫仍由 API 檢查角色、分館與名單負責人；既有 header 驗證 stub 仍僅供本機開發。

手勢邏輯測試：在 `apps/web` 執行 `../api/node_modules/.bin/ts-node --compiler-options '{"module":"CommonJS","moduleResolution":"node","esModuleInterop":true}' app/sales/headerGesture.test.ts`。

本機初始化（不重設既有資料）：在 `apps/api` 執行 `npx prisma generate`、`npx prisma migrate deploy`，再執行 `npx ts-node --transpile-only prisma/seed-sales.ts`，新增兩個示範身份及角色。開發模式 `/sales` 預設 staff `11111111-1111-4111-8111-1111111111c2`，`/manager` 預設 `11111111-1111-4111-8111-1111111111c3`；可用 `?tenant=…&branch=…&staff=…` 指定工作區。生產模式不自動選用這兩個示範身份。

流程與限制：

- 名單 = 未成交；狀態為未預約、未參觀、追蹤中。完成簽約後才轉為成交客戶，保留入館、GFP／InBody 與追蹤紀錄。同館同電話不可重複建檔。
- 專員只看自己的名單、申請及成交客戶；主管可看本館。既有 POS 客戶依原銷售員／分館顯示，可建立服務追蹤檔案。
- TO 依序為待審核、已核准／未核准、已使用；不可自我審核。核准綁定名單、方案、申請人及價格，單次使用。方案原價變更後須重新申請，未核准不可簽優惠價。
- 簽約存入不可編輯的條款、簽名向量、約定月費及審核快照，並建立會籍；会员摘要顯示約定月費。未發布方案條款時不能簽署。此操作不收款、不更新 `paid_through`，也不新增 POS 營收。
- 合約副本可檢視、列印／另存 PDF。既有種子合約為範本，正式使用前需由團隊核定條款（含優惠價與原條款的適用關係）；目前不是有電子憑證／身分核驗的正式電子簽章服務。
- 附件只接受每份 2 MiB 以內的 PDF、PNG、JPEG，保存在資料庫，下載需通過名單存取權限，不提供公開附件 URL。正式部署尚須資料保存政策、備份與健康資料保護配置。
- 續約追蹤包含今日起一個日曆月內到期的有效／暫停會籍。館內監測採本館紀錄，每 20 秒更新；目前在館人數不計超過 4 小時未離館的紀錄。簽約件數與 POS 實收分開計算。

測試：`cd apps/api && npm test`。`test/sales.e2e-spec.ts` 使用獨立測試租戶，覆蓋身份隔離、附件大小與下載、TO 審核／拒絕、簽名驗證、併發成交、月費快照、續約邊界與既有客戶追蹤。
