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
- Phase 3 設定層 kind：done。九個 kind 的 schema 都在 `story-proposal/references/data/`（`character`、`faction`、`world`、`premise`、`synopsis`、`prose-style`、`relationship-map`、`visual-setting`、`image-prompt-set`），`volume-outline` 也已建立；`bible.js` 是 JSON 優先、Markdown 相容，逐節 pool 與 materialize 有測試，`settings-compile.js` 負責遷移。示範書的 settings 檢查已通過。
- Phase 4 大綱層 kind：done。`book-outline`、`volume-outline`、`chapter-card`（章綱）、`scene-plan`（分鏡）schema 已齊；`outline_migrate.js` 會把章綱與分鏡 Markdown 轉成這兩種 JSON。
- Phase 5 追蹤層 kind：schema 已齊（`tracking-state`、`tracking-context`、`tracking-foreshadow`、`tracking-record`、`tracking-character`、`tracking-timeline`，個人狀態對應 `person-state`）。`tracking_migrate.js` 已能轉換 Markdown，`artifact_migrate.js` 是入口；實際書稿的套用由作者決定。
- Phase 6 書級狀態 kind：schema 已齊。`book-config`、`candidate`、`settings-log`、`proposal` 都有 schema。
- Phase 7 發布與分析：decided（defer）。`publish-profile`、`deconstruction-report`、`benchmark-report` 與短篇的 `short-settings`／`short-sections` 先不建 schema：它們是各 skill 的輸出或短篇根檔，格式仍隨流程變動；等對應 skill 先輸出穩定 JSON 再做，避免 schema 描述不存在的東西。
- Phase 8 遷移工具：done。`outline_migrate.js`、`tracking_migrate.js`、`migrate-layout.js`、`settings-compile.js` 都在；`artifact_migrate.js` 是單一入口（預設乾跑、`--apply` 才寫、不傳 `--force`），乾跑有衝突仍算成功，只有 apply 留下衝突才失敗。有合法主帳的書，追蹤視圖由 `tracking_commit.js` 擁有（含 `sync-views` 修復），遷移工具不再重複包裝它們；沒有主帳的舊書照舊遷移。它仍然只在 `story-long-write` 的部署內協調這四個步驟，這是 skill 獨立的邊界，不是缺陷。
- Phase 9 文件：done。`docs/DATA-CONTRACT.md` 與 `docs/reference/kinds.md` 已有（後者由 `scripts/build-kind-inventory.mjs` 產生，`docs:kinds:check` 防漂移）；每個 `story*` skill 都有 input／output schema 與 I/O 契約（含 `story-world-builder`），作者面的遷移 how-to 在 `skills/story-setup/references/upgrading.md`。
- Phase 10 審計：done。已跑 `check-oh-story-schemas`、`annotate-oh-story-schemas --check`、`docs:kinds:check`、`docs:api:check` 與 `pnpm verify`；並對 README、CONTRIBUTING、ARCHITECTURE、VALIDATION、RELEASING、DATA-CONTRACT 的指令與路徑宣稱做機械比對，修掉 `author_memory_commit` 的錯誤路徑與 `.mjs` 副檔名。示範書現在 `migration_audit` 全綠、`book_lint` 零錯誤、`artifact_migrate` 乾跑成功。`docs/VALIDATION.md` 的 `pnpm test:dsh:rc` 依作者指示改寫成現行相容線（`0.2.2-rc.5` 預設、`0.2.3-alpha.3` alpha）的說明。

剩下的開放項：

- 真實書稿的遷移套用仍由作者決定；工具只乾跑與報告，不自動改書。


## 單一 TOP 模型（修訂）

目標：所有書內文件都 thin-ref 同一份模型；`story-sim.js` 是腳本，不是第二套 JSON。

- 模型根是 `core.schema.json`。原 `story-sim.schema.json` 的 67 個 `$defs` 已併入，合計 104 個；`story-sim.schema.json` 已刪除。
- TOP 物件（定稿）：CHARACTER（character、personal state、adult）、SETTING（premise、synopsis、prose-style）、WORLD（world、faction、lexicon、places、items、visual assets、species）、RELATION、OUTLINE（book-outline、volume-outline、chapter-card、scene-plan）、TRACKING（tracking-state 與 views、tracking-character）、CONFIG（book-config）。
- LEDGER 不是 TOP 物件：它是提案迴圈（actor／container），由 `story-sim.js` 實作。流程狀態的 kind 是 `propose-topic`，工作檔在 `.story/propose-topics/<id>.json`，接受後刪除且不進 git。只有 `propose-topic` 知道 candidate；其他 skill 只讀編譯後的 items（accepted 與 candidate 混合）。
- setting-index 是索引投影，屬 SETTING／WORLD，不屬 LEDGER。
- concept 是 settings/.../concept/*.json 的持久檔，接受後保留：存一組可修改重播的 prompt 與被否決項目的歷史；下一個提案讀它並跳過已否決者。law 存接受後的文字，另記 concept id 作備註，不作 $ref。
- world.laws 覆寫存現行版本，歷史留在 git 與 LEDGER 工作檔。
- `$defs` 用攤平前綴（`CharacterDocument`、`RelationEdge`），因為現有工具只走訪頂層 `$defs`。
- 每種 kind 保留一份 thin 檔案：`allOf` 一份基底加自己的 `kind` const，根層用 `unevaluatedProperties: false` 關閉。
- 共用基底靠 `unevaluatedProperties`；`json-schema.js` 已支援並有測試。
- 內容生產由 `build-*` skill 負責（`build-character`、`build-fiction`、`build-world`、`build-relation`），取代原本的內容生產；`story-bible` 只留索引與檢查。
- `story-long-write` 管線：`story-sim.js plan compile` 產生卷計畫（章節範圍為主鍵、月份為投影），Outline 生成器產出大綱、CUT-list、正文，tracking 由 `story-sim.js` 更新。
- 試點：`relationship-map` 已成 thin 文件，`RelationDocument`、`RelationEdge` 進模型。

## Alternatives considered

- 一份巨型 schema 管全部 kind：段落與必填差異太大，`additionalProperties` 會失效。
- 每個 kind 各自一套驗證器：多份真相，正是要避免的。
- 先做文件再遷移：文件會描述不存在的東西；先做三個範本 kind 再寫文件。

## Risks

- 舊書的 Markdown 不會一次消失；讀取相容要留到遷移工具跑完。
- `tracking/_tracking-state.json` 是外部既有 schema，snake_case 例外要在 schema 標明。
- 每增加一個 kind 就多一份副本與同步面；共用 manifest 要持續維護。
- 文件若落後於 schema，會變成下一個漂移源；Phase 9 必須在 Phase 3–5 之後重跑。

來源：`.agents/notes/proposed/process/2026-12-12-json-io-contract.md`、`.agents/notes/implemented/feature/2026-12-12-proposal-ledger.md`、`.agents/notes/implemented/feature/2026-12-12-story-bible-index.md`、`.agents/notes/proposed/process/2026-12-12-shared-skill-assets.md`。
