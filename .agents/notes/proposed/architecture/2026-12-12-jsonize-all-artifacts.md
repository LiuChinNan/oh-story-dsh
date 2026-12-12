# Agent Note: 全書內產物 JSON 化的母任務

Status: Proposed

## Problem

「除了正文，書內產物一律 JSON」不是一個改動，而是一串跨 skill 的遷移：每個 kind 要有 schema、路徑、owner、candidate／accept／reject／accepted_pool、讀寫相容與文件。已經完成的決定散在四份筆記（JSON I/O 契約、提案帳本、設定索引、共用腳本），下一個 session 沒有一張總表可以知道「現在到哪、下一個是什麼」。

## Proposal

這份筆記是母任務清單。子任務仍各自在自己的筆記與 schema 裡記細節；這裡只記順序、狀態與完成定義。

完成定義（每個 kind 都一樣）：

1. 有 `*.schema.json`，`$id` 為 `oh-story/<kind>/v1`，`additionalProperties: false`。
2. 段落收在 `$defs`，不共用萬用 schema。
3. 有 canonical 路徑；舊 Markdown 只讀相容。
4. 有 candidate → accept／reject → accepted_pool。
5. 可物化成 JSON 文件。
6. 有測試：合法值、每個拒絕規則、冪等重跑。
7. 文件更新：SKILL.md、reference、CHANGELOG、決策筆記。

階段與狀態：

- Phase 0 契約與規則：done。`AGENTS.md` 的資料與介面契約；JSON I/O 契約筆記。
- Phase 1 核心工具：done。`shared/scripts/json-schema.js`、共用 manifest、`assets:check:shared`。
- Phase 2 新 skill：done。`story-proposal`（提案、pool、materialize）；`story-bible`（索引、檢查）。
- Phase 3 設定層 kind：in progress。已有 `character`、`faction`、`world` schema；`premise`、`synopsis`、`style`、`relationships`、`visual-assets`、`visual-prompts` 待做。`volume-outline` schema 已先行建立。
- Phase 4 大綱層 kind：next。`outline-book`、`volume-outline`（含 `$defs.event`）、`outline-chapter`、`outline-storyboard`。
- Phase 5 追蹤層 kind：migrate。`tracking-state`、`tracking-context`、`tracking-foreshadow`、`tracking-record`、`tracking-character`、`tracking-timeline`、`tracking-personal`。
- Phase 6 書級狀態 kind：migrate。`book-config`、`candidate`、`settings-log`、`proposal`。
- Phase 7 發布與分析：decide。`publish-profile`、`deconstruction-report`、`benchmark-report`、短篇的 `short-settings`／`short-sections`。
- Phase 8 遷移工具：pending。一次乾跑、一次套用、衝突不覆蓋。
- Phase 9 文件：pending。`docs/DATA-CONTRACT.md`、`docs/reference/kinds.md`、每 skill 的 how-to。
- Phase 10 審計：pending。`hai-audit-docs` 查文件與 schema 的矛盾；`pnpm verify`。

下一個切片（Phase 3 的第一個）：

- 選 `character`、`world`、`volume-outline` 三種作範本，先寫 schema 與 pool 測試。
- 再把 `bible.js` 的讀取改成 JSON 優先、Markdown 相容。

## Alternatives considered

- 一份巨型 schema 管全部 kind：段落與必填差異太大，`additionalProperties` 會失效。
- 每個 kind 各自一套驗證器：多份真相，正是要避免的。
- 先做文件再遷移：文件會描述不存在的東西；先做三個範本 kind 再寫文件。

## Risks

- 舊書的 Markdown 不會一次消失；讀取相容要留到遷移工具跑完。
- `tracking/_tracking-state.json` 是外部既有 schema，snake_case 例外要在 schema 標明。
- 每增加一個 kind 就多一份副本與同步面；共用 manifest 要持續維護。
- 文件若落後於 schema，會變成下一個漂移源；Phase 9 必須在 Phase 3–5 之後重跑。

來源：`.agents/notes/proposed/process/2026-12-12-json-io-contract.md`、`.agents/notes/proposed/feature/2026-12-12-proposal-ledger.md`、`.agents/notes/proposed/feature/2026-12-12-story-bible-index.md`、`.agents/notes/proposed/process/2026-12-12-shared-skill-assets.md`。
