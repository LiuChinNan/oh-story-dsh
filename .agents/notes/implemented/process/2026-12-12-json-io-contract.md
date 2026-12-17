# Agent Note: Skill 的機器 I/O 一律 JSON 加 schema 驗證

Status: implemented

## Problem

每個 skill 的 script 各自決定輸出形狀：有的印純文字、有的印陣列、有的印物件；輸入靠手寫檢查，沒有 schema。呼叫端（agent、工作台、下一個 skill）只能靠文件猜格式，錯誤訊息也不一致。`story-sim` 用 camelCase、追蹤帳本用 snake_case，同一個 repo 兩套慣例。

## Proposal

- 只有章節正文（`chapters/` 的散文）是 Markdown；其餘書內產物一律 JSON：設定條目、設定索引、大綱、卷綱、章綱、追蹤、設定日誌、提案、候選、`config.json`。母任務清單見 `.agents/notes/proposed/architecture/2026-12-12-jsonize-all-artifacts.md`。
- 每份 JSON 文件有 `schema_version` 與獨立 `kind`，例如 `kind: "proposal"`、`kind: "setting-index"`；一個 kind 一份 schema，文件自己的段落用 `$defs` 拆開（`counts`、`entries`、`duplicates` 各有定義），不共用一個萬用 schema。
- `kind` 的值用 kebab-case；需要身分時加 `id`。
- 重用 core 物件，不另造同義欄位：`target {kind, id}`、`item`、`rejection`、`finding`、`pool`、`document`。
- Kind 登錄（目標狀態；`done` 已 JSON，`migrate` 還是 Markdown，`prose` 是唯一例外）：
  `proposal` done、`setting-index` done、`candidate` done、`settings-log` done、`tracking-state` done（外部契約，`schema_version: 4`）、`tracking-context` migrate、`tracking-foreshadow` migrate、`tracking-record` migrate、`tracking-character` migrate、`tracking-timeline` migrate、`character` migrate、`faction` migrate、`world` migrate、`premise` migrate、`synopsis` migrate、`prose-style` migrate、`relationship-map` migrate、`visual-setting` migrate、`image-prompt-set` migrate、`book-outline` migrate、`volume-outline` migrate、`chapter-card` migrate、`scene-plan` migrate、`story-sim-person` done、`story-sim-volume-plan` done、`chapter` prose。
- 每個有結構化輸入或輸出的 skill，在 `references/data/` 放 `*.schema.json`（JSON Schema 2020-12 的子集）。
- 驗證器是 `shared/scripts/json-schema.js`：零依賴，支援 `$ref`、`type`、`const`、`enum`、`pattern`、`minLength`、`minimum`、`maximum`、`minItems`、`maxItems`、`not`、`oneOf`、`anyOf`、`allOf`、`required`、`properties`、`additionalProperties`、`items`。
- 舊名到新名的對照集中在 `shared/references/data/migration-map.json`（Markdown 標題或舊 JSON 鍵 → 新 JSON 鍵），由 script 讀取，不另外手抄一份。
- JSON 輸出加 `{ "schema": "<skill>/v1", ... }` 封套，印出前先驗證；不合格就非零退出，不印半成品。
- 退出碼：0 成功、1 領域錯誤或驗證失敗、2 用法錯誤。
- 錯誤輸出（`--json` 時）：`{ "schema": "<skill>/v1", "ok": false, "error": { "code", "message" } }`。
- 持久化欄位用 snake_case，與 `tracking/_tracking-state.json` 一致；`story-sim` 的 camelCase 記為既有例外，不擴大。
- 遷移順序：先新 skill（`story-proposal`、`story-bible`），再逐一回頭改既有 artifact；每改一個就補一個 schema 讀寫測試。舊書的 Markdown 只讀相容，寫入一律 JSON，並用一次遷移工具轉換。

## 長期規則（同步到 AGENTS.md）

- 只有章節正文是 Markdown。
- 一個 kind 一份 schema，段落進 `$defs`。
- 每個 kind 與段落都有 candidate、accept／reject、accepted_pool；否決不覆寫。
- 共用腳本走 `shared/manifest.json`，不複製給所有 skill。
- 不引入 novel-studio 的版面或 UI。

## Alternatives considered

- 全部產物都 JSON，包括正文：會毀掉作者面與工作台的 Markdown 流程，不採。
- 每個 skill 自己寫驗證：多套規則、多份真相，正是現在的問題。
- 引入 ajv：部署是檔案複製，沒有 node_modules；零依賴驗證器較適合。
- 一次改完 19 個 skill：沒有測試網，風險高於分批。

## Risks

- schema 可能太鬆（只驗封套）或太嚴（擋到既有書）；先驗機器介面，再逐步收緊。
- frontmatter 仍不是 JSON；它由 `book-lint` 的 F 組規則負責，不在本契約。
- 既有 script 在遷移前仍是舊格式；呼叫端要同時容忍兩種形狀。
- 共用驗證器是另一份副本，靠 `assets:check:shared` 保證一致。

2026-12-17 對帳：清單上的 kind 都已是 JSON，`docs/DATA-CONTRACT.md` 是現在的契約正本。`skill-io-envelope.test.mjs` 以具名例外釘住四個薄文件（`story-concept` 與 `story-world-builder` 的 input 與 output）：它們刻意收窄 `args` 與 `artifacts`，改 `$ref` 反而會放寬契約，所以不強制收斂。`story-sim` 的 camelCase 已全部改成 snake_case，文件中的舊例外敘述同步移除。

來源：本次工作區變更；`shared/scripts/json-schema.js`、`story-proposal` 與 `story-bible` 的 schema 與測試。
