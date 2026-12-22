# Agent Note: 認知的單一權威（角色 beliefs 退役、讀者欄位投影）

Status: Implemented

## Problem

知識層已有型別化的 `tracking-fact`（真相與讀者揭露）與 `tracking-knowledge`（認知邊），但同一件事「誰知道」仍有第二套表示：

- `tracking-character` 的自由文字 `beliefs[]`，經 `tracking-state.js` 疊進角色快照，再由 `knowledge_report.js` 原文照錄。
- `_tracking-state.json` 的 `timeline[*].reader_belief` 由作者手寫，`writer-prompt-assembly.js` 直接消費它當讀者錨點。
- `timeline[*].reveal_status`／`reveal_chapter` 則已經是事實的投影。

兩套表示會漂移，且 `knowledge_report` 只能把落差列成 `holder_has_two_models` 衝突，無法回答「X 相信什麼、為什麼」。

## Proposal

型別化的事實目錄與認知邊是唯一權威：

- `tracking-state.overlayEntryFiles` 在載入時投影時間線：`reader_belief` 由事實 statement 加 reader 狀態算出（已揭示給 statement，未揭示給作者 `reader_note`，沒有註記才退回客觀事實），`reader_note` 保留作者註記。作者不再寫 `reader_belief`；`entryShapes` 只列 `reader_note`。
- `Character.CurrentCore.beliefs` 移除。角色快照只存身份、位置、目標、狀態、能力、關係、未結事項；角色知道什麼一律由認知邊查詢。
- `knowledge_report.character_knowledge.beliefs` 由認知邊與事實命題投影，不再讀自由文字；舊條目的 `beliefs` 進 `unresolved` 並提示先跑 `knowledge_migrate`。
- `knowledge_migrate` 把舊自由文字轉成 `Fact(statement, truth: unknown)` 加 `Belief(believes_true, learned_from: assumed)`，並清掉主帳的舊 `reader_belief`（移到 `reader_note`）。
- `Knowledge.Reveal.changed_beliefs` 刪除：belief 主鍵是 `(holder_id, fact_id)`，沒有獨立 id。

## Alternatives considered

- 只保留衝突報表、不動兩套模型：衝突會永久存在，知識層仍不是單一權威。
- 直接刪 `reader_belief` 而不先投影：`writer-prompt-assembly` 的未揭示錨點會變空，正文品質無聲下降。
- 新增 `belief_ids[]`：belief 沒有獨立 id，欄位會指不到東西。

## Risks

- 未揭示事件的讀者誤解無法從事實完整推導；投影以 `reader_note` 為第一來源，沒有註記時退回客觀事實，讀者視圖只列已揭示事件以免泄露。
- 自由文字轉事實時 `truth: unknown`、`believes_true` 是粗略值，需作者補正。
- 舊書要跑兩步遷移（`knowledge_migrate` 再 `tracking_commit sync-views`）。

## Verification

- `node --test scripts/tests/*.test.mjs`：1527 tests，0 fail。
- `node scripts/check-oh-story-schemas.mjs packages/knowledge/oh-story`：schema lint OK。
- `node scripts/build-kind-inventory.mjs --check`：93 kinds，無漂移。
- `node scripts/sync-shared-assets.mjs --check`：無漂移。
