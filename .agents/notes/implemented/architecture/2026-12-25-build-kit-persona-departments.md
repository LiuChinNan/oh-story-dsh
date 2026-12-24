# Agent Note: build-kit 部門 persona 與 key-tree 議程

Status: Implemented

## Problem

`2026-12-18-schema-builder-skills.md` 要建 12 組 `build-*` skill，但 12 個 builder 會重複的機制（io 契約、身分、提案閘門、guide word 組裝）各有單一權威，重寫就是第二權威。同時 persona 粒度若只到 kind，無法表達「服裝歸服裝設計師、場景歸美術指導」的電影電視工業分工；群像批次（「書記一家」）跨 character／relation／faction 三種 kind，沒有單一 owner。

## Decision

途徑二落地：機制共用一次（build-kit），craft 每物件一份（persona 卡），薄殼每 skill 一頁。

- `shared/references/build-kit/` 三件：`persona-map.md`（部門映射，機器區塊 persona-map/v1 嵌在人讀文件裡；行粒度為 schema 領域物件、每物件主責唯一）、`grill-flow.md`（一批一主題、先條件後問題、未答列 questions）、`key-tree-walker.md`（議程契約）。
- `shared/scripts/key-tree.js`：唯讀走路器，輸出 `build-key-tree/v1` 議程；完整鍵路徑 glossary 的 `layer` 決定 identity 自動／guide 進問題池；內部 `$ref` 把被引用的 `$defs` 子樹納入議程；缺 glossary 條目報 `unreviewed`，`planned` 部門回報 `blocked`。
- persona 真相源仍是 `packages/knowledge/oh-story/roles/`，一卡一職稱；本刀新增九張：casting-director、costume-designer、intimacy-coordinator（ready/new）與 showrunner、production-designer、props-master、knowledge-editor、narrative-modeler、script-supervisor（draft，待製作人定稿）。
- 新增 `build-ensemble`（群像批次，`build-$top` 的落點：先結構後成員，一份多 item 提案）與 `build-character`（部門分段填答）兩個薄殼。
- `apply-story-io-contract.mjs` 擴及 `build-` skill，input/output schema 改為 thin（allOf skill-io InputCommon／OutputCommon 加 unevaluatedProperties: false），output 用 `run_status`。

## Alternatives considered

- 12 個獨立 skill：boilerplate ×12、機制複本 ×12，規則一改改 12 處。
- 一個通用 build-document skill 加 kind 參數：原筆記已否決的 kind switch。
- persona 寫進 kit 副本：違反「唯一名冊」與 novel-council §11 的動態讀取協定。
- kind 級單 persona：無法表達部門分工（服裝、道具、美術、親密協調各是不同職稱）。

## Consequences

- 新 builder 是薄殼：前置自檢 → key-tree 議程 → 逐部門讀卡 grill → classify-change → 提案；新增 builder 不寫機制。
- `apply-story-io-contract.mjs` 的區塊文字修正為現行 `run_status` 措辭；story-concept 與 story-world-builder 的受管區塊第 5 條被正規化為標準全文（既有漂移，本次一併收斂）。
- 外部 preset（oh-story-personas 名冊、novel-council §11）需由各自名冊收錄新卡，本 repo 不代做。
- glossary 新增 14 條 build-* io 完整路徑（thin schema 的頂層欄位），`book`／`args`／`proposal_id`／`questions`／`artifacts` 走 skill-io 片段的既有條目，不重複。

## Verification

- `node --test scripts/tests/build-kit.test.mjs scripts/tests/build-personas.test.mjs scripts/tests/oh-story-schemas.test.mjs scripts/tests/schema-consistency.test.mjs scripts/tests/skill-io-envelope.test.mjs scripts/tests/generated-assets-ignored.test.mjs`：39 pass 0 fail（含 persona 卡九張句式檢查、映射主責唯一、walker 紅綠與決定性、thin 契約、副本必須 ignored）。
- `pnpm test:scripts`：1685 pass 0 fail。
- `pnpm assets:check`（23 Skills、17 Roles）、`assets:check:shared`（76 assets，含 key-tree.js 與 build-kit 三件）、`annotate --check`（0 缺失）、`node scripts/check-oh-story-schemas.mjs --json`（0 findings）、`pnpm docs:check` 全綠。
- `ael check --strict --depth` 0 errors 0 warnings；`ael reconcile` 0 divergence／0 absence／0 failing forbids。

來源：`fcddbce7`（前兩張 persona 卡）、本提交。
