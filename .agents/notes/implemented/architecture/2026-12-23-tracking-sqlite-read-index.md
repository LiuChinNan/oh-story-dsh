# Agent Note: tracking 的 SQLite 讀取索引

Status: Implemented

## Problem

`tracking_query.js query --kind` 每次都要載入整個 tracking state 才能回答一個條目查詢，成本隨章數與條目數線性成長。`2026-12-23-tracking-in-sqlite.md` 提出兩個放法，製作人裁定放法 B：SQLite 只當 JSON 之上的索引／快取，JSON 仍是權威，只解決查詢速度。

## Decision

- 新 shared 腳本 `tracking-index.js`，用 `node:sqlite` 的 `DatabaseSync`（`engines.node >= 24`，不需要原生依賴）。索引檔在 `<book>/.story/cache/tracking-index.sqlite`，WAL 模式，永不進版控（`.gitignore` 的 `**/.story/cache/`）。
- 索引只從 JSON 建：manifest 行加條目檔原檔。沒有任何寫入路徑會讀它，它也只寫 `.story/cache/`，不碰 `tracking/`。
- 廉價失效：只讀 `_tracking-state.json` 的 `state_revision` 與 manifest 行算指紋；指紋與 DB 記錄不同、DB 缺失、損壞或 schema 版本不符時，在一個交易內重建。重建前後都以 JSON 為準。
- Schema 只有兩張表：`meta(key, value)`（`schema_version`、`fingerprint`）與 `entries(kind, id, chapter, payload)`，加 `(kind, chapter)` 索引。沒有投機的欄位或表。
- `tracking_query.js query --kind` 的 raw 條目 kind（`tracking-character`、`tracking-promise`、`tracking-event`、`tracking-faction`、`tracking-world`）走索引；`queryEntries` 內任何索引錯誤都退回原本的 JSON 條目路徑。正確性永不依賴快取。
- 具名指令（`event`、`timeline`、`character`、`context`、`who-knows`、`secrets`）與 story kind 的查詢留在 JSON：它們是跨條目的派生答案，`createQuery` 本來就要載入整個 state。
- facts／knowledge 不進索引：它們不在 manifest，納入會破壞「只讀 checkpoint 就能失效」的廉價檢查。

## Alternatives considered

- SQLite 當權威工作存儲（放法 A）：製作人拒絕，JSON 仍是正本。
- 單一 JSON 文件加原子 rename、或 LMDB：製作人裁定留作替代；前者仍是原子性問題的最小解，後者沒有 SQL 查詢。
- 把 Review 帳本也併進 SQLite：不做，它是另一個 append-only 契約。

## Consequences

- 索引是第二個表示，可能與 JSON 漂移；但它是可棄的，指紋不符就重建，且所有查詢都有 JSON 回退。
- 新增 `.story/cache/` 這個工作目錄，以及 `tracking-index.js` 的三份生成副本（story-import、story-long-write、story-review）。
- `docs/reference/repo-map.md` 的 shared 腳本計數由 51 改為 52。

## Verification

- `node --test scripts/tests/tracking-index.test.mjs scripts/tests/tracking-query.test.mjs`：19 pass，涵蓋 parity、commit 後指紋更新、DB 刪除或損壞重建、`tracking/` 逐位元組不變、索引檔被 gitignore。
- 完整 `pnpm test:scripts`：1607 pass、0 fail。
- `node scripts/sync-shared-assets.mjs --check`：exit 0。
- `ael check --strict --depth`：0 errors、0 warnings。

來源：`2026-12-23-tracking-in-sqlite.md`，以及 2026-12-23 的製作人裁定。
