# 協作指南

給一起開發雅典健身 SaaS 的夥伴。第一次加入請從「第一次設定」做起，之後每次開發照「日常流程」走。

## 專案結構

```
apps/
├── api/   後端：NestJS + Prisma + PostgreSQL（預設 port 3001）
│   ├── prisma/schema.prisma   資料表定義
│   ├── prisma/migrations/     資料庫異動紀錄（一律跟程式一起 commit）
│   ├── prisma/seed*.ts        示範資料（全部是假資料）
│   ├── src/<模組>/            各功能模組：booking、sales、coaches、pos…
│   └── test/                  整合測試（連真實 PostgreSQL）
└── web/   前端：Next.js App Router（團隊慣用 port 5008）
    └── app/
        ├── member/     會員端（/）
        ├── staff/      櫃台（/staff）
        ├── sales/      銷售（/sales、/sales/internal）
        ├── manager/    主管（/manager、/manager/presentation）
        ├── coach/      教練（/coach）
        ├── workspaces/ 角色總入口
        └── components/ 共用元件（SearchSelect、PillNav、表單）
docs/      版本紀錄與其他文件
```

分工時以「角色資料夾」或「後端模組」為單位，比較不容易互相改到同一個檔案。

## 第一次設定

需求：Node 22、pnpm 10、PostgreSQL 16。

```bash
git clone git@github.com:alanchiu63-boop/athens-gym-saas1111.git
cd athens-gym-saas1111
pnpm install

cp apps/api/.env.example apps/api/.env          # 改成你自己的資料庫連線
cp apps/web/.env.example apps/web/.env.local

pnpm db:migrate
pnpm db:seed

# 兩個終端機分別執行
PORT=3001 WEB_ORIGIN=http://localhost:5008 pnpm dev:api
PORT=5008 NEXT_PUBLIC_API_URL=http://localhost:3001 pnpm dev:web
```

開啟 http://localhost:5008/workspaces 可以看到所有角色入口。

## 日常流程

1. **從最新的 main 開分支**，不要直接改 main：
   ```bash
   git switch main
   git pull
   git switch -c feat/coach-calendar
   ```
2. **分支命名**：`feat/` 新功能、`fix/` 修錯、`docs/` 文件、`chore/` 雜項。名稱用英文小寫加連字號。
3. **小步提交**，訊息格式沿用專案慣例：
   ```
   feat(web): 教練端新增請假申請
   fix(api): 取消預約時未退回月額度
   docs: 補充 POS 操作說明
   ```
   括號內是範圍：`api`、`web`、`db`、`seed`。
4. **推上去並開 PR**：
   ```bash
   git push -u origin feat/coach-calendar
   ```
   到 GitHub 按「Compare & pull request」，base 選 `main`，填好 PR 範本，指定一位夥伴 review。
5. **合併前**：自動檢查（CI）要全部打勾、至少一位夥伴核准。合併時用 **Squash and merge**，讓 main 的歷史一個 PR 一筆。
6. 合併後刪掉分支，回到第 1 步。

一個 PR 只做一件事。超過幾百行的變更，請先拆小或先開 issue 討論。

## 資料庫異動

- 改 `schema.prisma` 後，用 `cd apps/api && npx prisma migrate dev --name 描述` 產生 migration，並跟程式一起 commit。
- **已經合併進 main 的 migration 不要再修改**。要改就再加一個新的 migration。
- 兩個人同時加 migration 時，後合併的人先 `git pull`，確認 migration 順序正確、`pnpm test` 通過再合併。

## 測試

```bash
pnpm test                                  # 後端整合測試，需要 apps/api/.env 的 TEST_DATABASE_URL
node apps/web/node_modules/typescript/bin/tsc --noEmit -p apps/web/tsconfig.json   # 前端型別檢查
```

PR 會自動跑同樣的檢查，詳見 `.github/workflows/ci.yml`。

## 絕對不要 commit 的東西

- `.env`、`.env.local`、任何密碼、API key、Vercel／資料庫憑證
- 真實會員、員工、教練的個資，或資料庫備份檔（示範資料一律寫在 seed 裡，用假名、假電話）
- `node_modules`、`.next`、`dist`
- 合約、報價、銀行帳戶等商務文件（請放共用雲端硬碟，不要放進程式庫）

不小心 commit 了機密：**不要只是刪掉再 commit**，請立刻通知 repo 管理者，並更換那組密碼或金鑰。

## 已知限制（開發時請記得）

- 登入仍是開發用的 header stub（`X-Tenant-Id`、`X-Staff-Id`、`X-Member-Id`），正式上線前必須換成真正的登入。
- 金流只有介面（`PaymentProvider`），尚未串接。
- 舊版本保存在 `archive/*` 分支與 tag，**只供查閱，不要在上面開發**。說明見 [docs/VERSIONS.md](docs/VERSIONS.md)。
