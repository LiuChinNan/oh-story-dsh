# Agent Note: 番茄發布參考資料由 Markdown 改為 JSON

Status: Implemented

## Problem

`story-publish/references/` 的番茄候選值（閱讀標籤、內容標籤、短故事分類）原本寫在 Markdown 的 `## 欄位` 區塊，由 `check-publish-format.js` 的 `loadOptions` 用正規表達式抓 `候选值：…` 與 `规则：…选 N 个`。同一份檔案同時是給人讀的說明與給程式讀的資料，格式一改就兩邊漂移；`fanqie.md` 的 frontmatter 又另外用 JSON 描述同一批欄位，規則有兩種表示法。Markdown 沒有結構可檢查，漏一個候選值不會有任何訊號。

## Decision

- 四個純資料檔改成同名 JSON：`fanqie-content-tags.json`、`fanqie-reading-female.json`、`fanqie-reading-male.json`、`fanqie-short.json`，Markdown 原檔刪除，JSON 是唯一正本。
- `fanqie.md` 保留 Markdown：frontmatter 仍是 `loadSpec` 讀的欄位規格，正文是作者說明；`tag_sections.files` 全部改指 JSON。
- `check-publish-format.js` 的 `loadOptions` 只讀 JSON（`collectOptions` 遞迴收集 `候选值` 與 `规则` 的數量上限），Markdown 分支刪除。`loadSpec`／`referenceMeta` 仍支援 `.md` frontmatter 與 `.json` 的 `$meta`，因為 `fanqie.md` 的長篇規格還在 Markdown。
- 轉換工具 `scripts/md-data-to-json.mjs` 掃描整個 bundle（188 個 `.md`），分類為 contract（載入器要讀的 Markdown）、prose（說明文）、data（帶 `候选值` 的資料目錄）；只有 data 轉 JSON。清單寫入 `scripts/data-md-inventory.json`，鍵名盤點寫入 `scripts/data-md-keys.json`。
- 表格轉成 `TableNode`：表頭經 NFKC 與去強調記號正規化後作為欄名，每列資料轉成以欄名為鍵的物件；分隔列是必要結構（缺了就是 unparsable），逸出的 `\|` 是儲存格內容，重複欄名是錯誤。空資料表保留表頭（`{ header, rows: [] }`）。`ObjectNode`、`ListNode`、`TextNode`、`TableNode`、`ScalarNode` 五個共用節點類別同時寫在工具與 `scripts/formal/md-json-node.schema.json`。
- 鍵名盤點涵蓋標題鍵與單行 `key：value` 段落鍵，逐鍵記錄原始拼寫、正規化名、語言（zh／en／mixed／none）、冒號形式（none／fullwidth／halfwidth／both）、形狀（single／multi／child／list）與推斷型別。同一意義的多種拼寫收斂到同一正規化名，對照表在 `data-md-keys.json` 的 `normalization.aliases`；正規化不折疊繁簡（repo 沒有轉換字典）。
- 型別推斷只認字面量（整數、浮點、布林、null、ISO 日期）；描述性散文（`日期: 一個發佈時間`）一律是字串，模稜兩可時記多型別或 `unknown`，不猜。
- 每個鍵做跨檔追蹤：定義處 file:line 與所有參照 file:line，分為 skill（SKILL.md）、reference（其他 `.md`）、data（`.json`）、script 四類；只出現在 SKILL.md／scripts 的鍵標為 orphan。Joern CPG（`packages-cpg.bin`、`scripts-cpg.bin`）存在但本機沒有可查詢的 Joern CLI／jar，腳本位置以 grep 追蹤（分不出讀或寫），理由記在 `trace.joern`。
- `scripts/formal/MdJsonConversion.tla`／`.cfg` 用 TLA+ 建模 Markdown 讀者與 JSON 讀者對同一份文件的觀察，TLC 在 `MaxLen = 4`、`Values = {"p","q"}` 的有界字母表上檢查 `StructureMatches`、`NoContentLost`、`ReaderObservesSame` 三個不變式。

## Alternatives considered

- 繼續用 Markdown 加正規表達式：一份文字兩個讀者，改格式就得同步兩個解析器，也無法用 schema 檢查。
- 全部 Markdown 都轉 JSON，包括 `SKILL.md` 與 role prompt：載入器與 `oh_story_bundled_reference` 以 Markdown 服務這些檔案，轉了會壞。
- 手動轉四個檔案：一次正確，但沒有可重跑的證據，也沒有分類規則可套用到下一個平台。
- 執行期才轉換：每次執行都要解析 Markdown，錯誤延後到使用時才出現。

## Consequences

- 候選值只有一份 JSON 正本；`fanqie.md` 只留規格與說明，不再有 `## 欄位` 候選值區塊。
- `loadOptions` 不再接受 Markdown；新增平台資料必須是 JSON。
- `scripts/data-md-inventory.json` 與 `scripts/data-md-keys.json` 是產物：bundle 的 Markdown 增刪或行號移動後要重跑 `node scripts/md-data-to-json.mjs --write` 與 `node scripts/md-data-to-json.mjs --keys`。
- bundle 仍有 184 個 Markdown（63 contract、121 prose），只有 4 個資料檔轉換。

## Verification

- `node --test scripts/tests/md-data-inventory.test.mjs scripts/tests/md-json-schema.test.mjs scripts/tests/md-key-inventory.test.mjs`：5 + 11 + 8 項通過（含 `loadOptions` 讀四個 JSON 目錄、`fanqie.md` 仍供 `loadSpec` 但不供 `loadOptions`、表格節點與鍵名追蹤）。
- `node scripts/md-data-to-json.mjs --check`：清單與樹一致（188 個 `.md`：4 data／63 contract／121 prose，已轉換 4）。
- `node scripts/formal/check-samples.mjs`：4 個轉換檔與 git 歷史中的原 Markdown 等價（內容 diff 0、結構往返 diff 0、1 個刻意的 `$meta` 參照更新）。
- TLC（tla2tools 2026.12.11，`tlc2.TLC -config MdJsonConversion.cfg MdJsonConversion.tla`）：16,866 個初始狀態、生成 99,551 個狀態、82,685 個相異狀態、0 個錯誤，完整搜尋深度 5。
- `pnpm test:candidate` 16 項、`pnpm test:reverse-settings` 13 項、`pnpm test:story-sim` 24 項、`pnpm --filter @oh-story/dsh exec vitest run tests/story-flow.test.ts` 42 項，全部通過。
- `pnpm verify` 通過（26 個 vitest 測試檔、227 項）。
