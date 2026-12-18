# Agent Note: 知識兩層的型別化落地切片

Status: Implemented

## Problem

`2026-12-13-knowledge-layers.md` 提出「真相層、角色認知層、讀者層」後，`knowledge/v1` 只落了 `$defs`，沒有事實的儲存 kind；同一件事「誰知道」仍散在 timeline 的 `reader_belief`、角色的自由文字 `beliefs`、`tracking-secret` 與 `world.reveal`。`knowledge_report` 只讀得到 timeline、角色快照與世界觀事實，無法回答「X 相信什麼、為什麼」，也沒有任何地方能表達「只有讀者知道、角色不知道」。

## Decision

採用「事實實體加認知邊」，並把三種受眾拆開：

- `tracking-fact`（新 kind）是真相層的一份事實：`fact_id`、`statement`、`truth`、`subject_id`、`secret`、`reader`、`evidence_refs`。讀者的揭露狀態只存在這裡一次。
- `tracking-knowledge` 是認知邊：`holder_id` 指向 `fact_id`，帶 `belief_state`、`learned_from`、`learned_at`、`confidence`、`evidence_refs`。主鍵是 `(holder_id, fact_id)`，沒有自由 `belief_id`。
- `reveal` 是投影，不是資料：`author` 恆為真相（不落盤）、`character` 由邊的認知程度決定、`reader` 只取自事實。`knowledge_report` 對每條邊輸出這三欄。
- 認知是時間性的：`learned_at.chapter` 晚於查詢章號的邊，在該章不算知道。
- `knowledge_report` 同時保留舊來源，並把矛盾列進 `conflicts`（讀者揭露不一致、事件角色沒有對應邊、同一持有者同時有自由文字與型別邊），不替作者選邊。

## Alternatives considered

- 只做 `Fact.known_by[]` 集合（CK3 的 `known_secrets` 直譯）。它不能回答「為什麼相信」，也分不出「不知道」與「相信相反的版本」。
- 在每條邊複製 `reader` 布林。同一事實會有 N 份讀者狀態，等於第二份真相。
- 一次刪掉 timeline 的 `reader_belief`。`writer-prompt-assembly.js` 仍消費它，先刪會讓正文生成失去讀者錨點；本切片改為調和並記錄衝突，下一刀再搬。

## Consequences

- 真相、角色認知、讀者認知各自只有一個權威來源，且三者可以互相矛盾而不遺失。
- `tracking-fact` 尚未進 `schema-modules.json` 的 module 歸屬（那是 core 的 `$defs` 對照），只登記在 kind 清單。
- 自由文字的 `beliefs`、timeline 的 reader 欄位仍在；`conflicts` 會持續顯示它們與型別層的落差，直到下一刀搬完。
- 舊書的 migration 尚未寫；匯入時再做一次性轉換。

## Verification

- `node --test scripts/tests/knowledge-report.test.mjs scripts/tests/knowledge-schema.test.mjs`：39 tests，0 fail。
- `node scripts/check-oh-story-schemas.mjs packages/knowledge/oh-story`：schema lint OK。
- `node scripts/build-kind-inventory.mjs --check`：95 kinds，無漂移。
- `pnpm check:modules`：12 tests，0 fail。
- `node scripts/sync-shared-assets.mjs --check`：三份 `knowledge.schema.json` 副本已同步。
- 示範書：`scripts/demo-fixtures/story/plan-b-knowledge-demo-typed`，`node .../knowledge_report.js --book ... --chapter 3` 顯示 F001 對明里是 `character:false reader:true`，F002 是 `character:true reader:false`，F005 只有讀者知道。
