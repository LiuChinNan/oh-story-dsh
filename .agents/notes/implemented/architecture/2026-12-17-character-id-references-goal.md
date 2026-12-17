# Agent Note: 引用端改用 character_id 與模組化 trimmed fixture

Status: Proposed

## Problem

角色已經是 x-tag 實體，但引用端仍用 `character_slug` 當鍵：關係目標（`Relation.target_character_slug`）、變更清單（`Character.Delta.character_slug`、replay changes）、提案 target（`tracking.personal:<slug>`）。slug 是可讀 handle，不是身分；拿它當鍵，角色改 slug 就會斷鏈，也無法跨書比對。

另外，模組測試需要一本小而有代表性的書，從 `../github.work.novel.antqueen_2029/蟻后的前夜` 裁剪而來；現有 fixture 各偏一個模組，沒有一本同時具備設定、大綱、追蹤與正文的最小整合樣本。

## Proposal

Phase 1（done）：提案 target 的文件改寫 `tracking.personal:<x-tag>`；`targets.js` 的路徑本來就照 id 拼接。

Phase 2（done）：`Character.State` 新增必填 `character_id`（XTagId）。檔名必須等於 `character_id`；`character_slug` 保留為可讀搜尋 handle，不是鍵。`derive` 依 settings id 寫檔，`replay --write` 寫回 draft 的 id 檔名。

Phase 3（done）：`Relation.target_character_slug` 改成 `target_character_id`（XTagId）；story-sim 的關係驗證與 snapshot 的 `subject`／`from`／`to` 都改用 id。

Phase 4（done）：`Character.Delta.character_slug` 與 replay changes 改成 `character_id`；replay 以 id 建索引，報告仍顯示 slug。舊 change 文件的 slug 值不再被讀取，需以名冊改寫成 id（不保留相容）。

Phase 5（done）：建立 `scripts/demo-fixtures/story/antqueen-modules/`：從來源書以現行工具遷移並裁剪（71 檔、114,577 bytes），含 config、現行 settings、卷一綱、第 21 章章卡與序列、追蹤主帳與條目、個人狀態、逐章記錄、兩章正文；不含 `正文.old`、`追踪.old`、`.story/work`、`.story/proposals`、`outline/.old`。來源沒有現行 JSON 形態的 settings／personal／sequence 借用既有 fixture，README 逐項記錄；派閥三份（`江戸氏一族` 借自既有 fixture，`學生會`、`劍道社` 新寫並通過 schema）。

Phase 6（done）：每個 Phase 都有單元測試；fixture 另有 `demo-fixture-modules.test.mjs` 守住模組齊全、150 KB 預算與 JSON 可解析。`pnpm test:scripts`、`pnpm test:schema-consistency` 與 `ael check --strict --depth` 全過。

## Alternatives considered

- 只把檔名改成 x-tag，文件與引用端仍用 slug：檔名與內容各說一套，引用端仍會斷。
- 一次改完四個層次：blast radius 太大，無法分清哪一層壞了；分成可獨立驗證的 Phase。
- 用既有 fixture 代表整合書：每個都只覆蓋一個模組，拼起來也不是同一本書。

## Consequences

- Phase 2 之後，personal 文件同時有 `character_id`（身分）與 `character_slug`（搜尋）；兩個欄位各有單一職責。
- 舊書與舊 changes 需要 `migrate-keys`；沒有已存在的 JSON 書時，工具只作轉換與報告。
- fixture 是從真實書裁剪的成人向內容；所有角色都是成年虛構角色，裁剪規則要排除未成年段落。

## Verification

```bash
pnpm test:scripts
pnpm test:schema-consistency
ael check --strict --depth
```
