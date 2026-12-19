# Agent Note: Review 是概念決策的唯一帳本

Status: proposed

## Problem

`2026-12-16-candidate-accepted-pool.md` 同時主張兩件事：`Concept.Document` 是帳本，以及 `concept.schema.json` 的三個 phase 清單先不動、Review 只是通用片段。結果是同一批作者決定有兩份表示，而 `Concept.Phase` 以時間範圍識別、`Candidate` 以 id 識別，兩本帳沒有共同身分。作者原話也只在 concept 的 `raw_inputs`，Review 沒有位置放。

## Proposal

選 A：Review.Document 是唯一決策帳本，concept 的時間軸是它的投影。

- 作者原話進 `Review.Document.raw_inputs`（`RawInput { id, at, text, source? }`），逐字、只追加。
- 候選進 `candidates`，以 `from_raw_input_ids` 指回原話；`reason` 記 AI 為什麼提。
- 接受與否決沿用同一 id 進 `accepted`／`rejected`；`rejected` 保留原文與理由。
- `Concept.Phase` 由 accepted／candidate 的 `content` 投影而來，`settings-compile` 不得再讀 concept 檔裡自己存的三個清單。
- `concept.schema.json` 最終只留語意中繼資料（`id`、`topic`、`name`、`type`、`subtype`、`status`）與 `review_id`。

另一個方案 B 是兩本帳分工：Review 管提案決策，Concept 管時間軸，以 `phase_id`／`origin_candidate_id` 對帳。B 保留兩個聚合邊界（subject 對 topic），但要維護對帳驗證器，且作者手改 concept 時仍有第二個寫入者。

選 A 的理由：身分只有一份、寫入只有一條路、否決記憶自動可用，且符合本 repo「通用容器優先」與讀寫分離。選 B 的唯一條件是：投影等價測試失敗，且差額的 phase 全都是作者直接編輯、沒有原話也沒有候選；那時才承認兩個寫入者。

## 已落地的第一切片（2026-12-20）

- `review.module.schema.json`：新增 `RawInput` 與 `Timestamp`；`Review.Document` 必填 `raw_inputs`；`Candidate.Metadata` 加 `content`、`reason`、`from_raw_input_ids`；三份清單的 `target` 一律用 `Ref`；`Candidate.Document.text` 改名 `content`。
- `review.js append --to raw-input` 是作者原話的唯一追加路徑；四份清單共用 id 空間。
- `candidate.js` 的候選檔欄位統一為 `content`、`created_at`（順手修掉排序讀 `createdAt` 的舊錯）。
- demo 帳本的 `target` 從檔案路徑改成邏輯身分 `outline.chapter:8`。

下一切片是投影：`settings-compile` 從 `review_id` 讀帳本、concept 檔移除三個清單、concept.js 的 append 退場，並以一本 fixture 做逐位元組等價測試。

## Alternatives considered

- B（兩本帳、共用身分）：暫不選，理由是對帳程式與第二個寫入者；若投影等價失敗且差額不可表示成原話加候選，再採用。
- 每個 kind 各自一個 `status` enum：拒絕，同一生命週期四套字彙，且回答不了被否決的原文是什麼。
- 整段 event sourcing：暫不，append-only 的原話加 accepted／rejected 已足夠。

## Risks

- 帳本與實際文件分叉。緩解：投影有漂移檢查，且只有一個寫入者。
- 候選與 accepted 重複保存內容。替代方案是指標，但 accepted 被作者編輯後就失去原始紀錄；先接受重複。
- `raw_inputs` 永久累積會撐大 context。上限或摘要策略是使用者的決定，不由 schema 寫死。
- 一次搬十個 kind 的 diff 太大。先做一個 subject，再做下一個。

## Verification

- `node --test scripts/tests/review-contract.test.mjs scripts/tests/candidate.test.mjs scripts/tests/proposal.test.mjs scripts/tests/oh-story-schemas.test.mjs scripts/tests/module-ownership.test.mjs scripts/tests/module-edges.test.mjs scripts/tests/context-labels.test.mjs scripts/tests/schema-consistency.test.mjs scripts/tests/naming-identity-gate.test.mjs`：135 pass，0 fail。

來源：`2026-12-16-candidate-accepted-pool.md`、`2026-12-12-proposal-ledger.md`、`2026-12-13-concept-compiler.md`、`2026-12-17-review-ledger-and-snapshot.md`，以及 2026-12-20 的四代理架構評審。
