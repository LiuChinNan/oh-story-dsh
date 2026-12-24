# Agent Note: tracking 改存 SQLite

Status: Rejected

## Problem

現在的 tracking 是多檔案的檔案式資料庫：`_tracking-state.json` 是 checkpoint，`tracking/{characters,foreshadow,timeline,facts,knowledge}/` 是一條一個 JSON 的活狀態，`_tracking-state.json` 的 `manifest` 記每條條目檔的 md5，派生視圖由腳本重生。寫入由 `withProjectWriteLock` 的 `tracking/.tracking-commit.lock` 序列化，一次章節交易要寫 delta 記錄、條目檔、視圖與 checkpoint 四種檔。讀取靠 `loadState()` 全量載入並逐檔驗證 schema。

這個設計的代價是：一次提交不是原子操作，中途失敗會留下漂移，只能靠 `check --strict` 事後發現再修；manifest 是第二份雜湊真相，會與檔案漂移；併發只有鎖檔，沒有讀寫並行；查詢（`tracking_query`、`knowledge_report`）要把所有條目檔載進來；每次讀取都重跑 schema 驗證。

它同時有必須保留的優點：JSON 可逐行 diff、schema 契約明確、x-tag 是穩定身分、寫入者只有投影器一條路。

## Proposal

用 SQLite 當工作存儲，公開的 JS API 不變：`loadState`、`applyTransaction`、`checkProject`、`writeViews` 的簽章與語意保留，內部把檔案 IO 換成 SQL 語句。`engines.node` 已是 `>= 24`，`node:sqlite` 的 `DatabaseSync` 可用，不需要原生依賴。

資料庫位置有兩種放法，這是本提案要你裁定的核心：

- 放法 A（建議）：SQLite 是權威的工作存儲，committed 的產物是一份確定性的 JSON 匯出。寫入在一個 `BEGIN IMMEDIATE` 交易內完成，匯出在同一流程寫出；git 只看得到匯出，`.sqlite` 檔進 ignore。
- 放法 B：SQLite 只是 JSON 之上的索引／快取，JSON 仍是權威，漂移就重建 DB。只解決查詢速度，不解決原子性。

Schema 草案（放法 A）：

```sql
PRAGMA journal_mode = WAL;
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  book_title TEXT, last_committed_chapter INTEGER, imported_through_chapter INTEGER,
  state_revision INTEGER NOT NULL, context JSON NOT NULL, skipped_chapters JSON
);
CREATE TABLE chapters (chapter INTEGER PRIMARY KEY, title TEXT, mode TEXT, delta JSON NOT NULL);
CREATE TABLE entries (
  kind TEXT NOT NULL, x_tag TEXT NOT NULL, chapter INTEGER,
  payload JSON NOT NULL, PRIMARY KEY (kind, x_tag)
);
CREATE INDEX entries_by_chapter ON entries (chapter);
CREATE TABLE wordcount_records (chapter INTEGER PRIMARY KEY, record JSON NOT NULL);
CREATE TABLE facts (x_tag TEXT PRIMARY KEY, payload JSON NOT NULL);
CREATE TABLE knowledge (x_tag TEXT PRIMARY KEY, payload JSON NOT NULL);
```

不變量：

- 單一寫入者：一個 `BEGIN IMMEDIATE` 交易取代鎖檔；讀者靠 WAL 與寫入並行。
- x-tag 仍是主鍵，schema 驗證仍在寫入前執行（保留 `json-schema.js` 的同一份契約）。
- 視圖仍由腳本擁有、從查詢重生，不手改。
- 既有不變量（成年角色、entity ids 是 x-tag、state 是可重建投影）不動。

API 與 CLI：

- 公開 exports 不變；`tracking_commit.js` 的子指令與輸出格式不變。
- `check` 改成三件事：每列 payload 過 schema、DB 與匯出逐位元組一致、`PRAGMA integrity_check`。manifest 可以刪除，因為 SQLite 自己保證檔案一致。
- `tracking_migrate.js` 加 `--to-sqlite`（讀 JSON 樹、驗證、一個交易插入）與 `--export`（DB 寫回 JSON）。只做一次遷移，不做雙寫。

## Alternatives considered

- 維持 JSON，只加讀取索引：最便宜。解決查詢，不解決原子性與併發。
- 改成單一 JSON 文件加原子 rename：用一個檔案的原子替換解決多檔不一致，不需要資料庫；但每次提交都整份重寫，也沒有索引。若痛點只是原子性，這個比 SQLite 更小。
- LMDB 或 LevelDB：沒有 SQL 查詢，遷移工具也要自己寫。
- Review 帳本一起進 SQLite：暫不。它是 append-only 的另一個契約，混進來會讓兩個系統的邊界消失。

## Risks

- 二進位產物：DB 絕不能進 git；committed 的必須是確定性匯出。匯出的鍵序、縮排、時間戳要位元組穩定，否則 diff 全是噪音。
- 兩個表示仍可能漂移：DB 與匯出是新的「兩個真相」，`check` 要同時比對，不能只驗 schema。
- 合併衝突：兩個分支各改 DB 時，合併面是匯出；合併後 DB 必須重建。這條要在文件寫清楚。
- `node:sqlite` 相對年輕，跨 Node 版本的 API 可能變動；把它包在一個存儲介面後面，讓替換成本有界。
- 測試大量依賴檔案位元組與目錄結構，遷移會暴露測試缺口；這是遷移的真正成本，不是程式碼量。

## Verification

- 先量測再承諾：對最大的 demo fixture 量 `loadState` 與一次章節提交的時間、條目檔數、漂移事件數。若痛點只是查詢速度，選單一 JSON 或放法 B；若痛點是原子性與併發，才選放法 A。
- 紅綠證據：一個在提交中途殺掉行程的測試，斷言 DB 沒有半套狀態。現行檔案版做不到這件事，正是本提案的動機。
- 等價證據：同一筆交易走 SQLite 後的 JSON 匯出，與現行 `applyTransaction` 的輸出逐位元組相同。
- `ael check --strict --depth` 與完整 `pnpm test:scripts`。

來源：`tracking-transaction.js`、`tracking_commit.js`、`tracking-state.js`、`2026-12-23-propose-apply-default.md`、`2026-12-23-adopt-two-step.md`。

## Outcome

本提案主張的「SQLite 只當讀取索引／JSON 為權威、committed 的產物是確定性 JSON 匯出」（放法 A／B）已被 2026-12-23 製作人裁定反轉，改由 `proposed/architecture/2026-12-23-tracking-sqlite-state-store.md` 承接：SQLite 是 tracking state 的唯一真相與唯一歷史，提案與 Review 帳本仍是 JSON，舊 JSON 遷移後歸檔。原名與本文留在 git 歷史，方向反轉的來由見新筆記 `:7`。

## Risks

- 若有人依本文的 `tracking_migrate.js --export` 或「DB 進 ignore、git 只看匯出」實作，會與現行裁定衝突，並重新製造 DB 與匯出兩份真相。
- 本文的放法 B 只解決查詢速度，不解決多檔送出非原子；已在 b3e35f45 回滾的讀取索引即為實例。
