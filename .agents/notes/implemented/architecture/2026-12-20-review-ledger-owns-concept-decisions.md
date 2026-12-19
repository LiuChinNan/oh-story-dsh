# Agent Note: Review 是概念決策的唯一帳本

Status: Implemented

## Problem

`2026-12-16-candidate-accepted-pool.md` 同時主張兩件事：`Concept.Document` 是帳本，以及 `concept.schema.json` 的三個 phase 清單先不動、Review 只是通用片段。結果是同一批作者決定有兩份表示，而 `Concept.Phase` 以時間範圍識別、`Candidate` 以 id 識別，兩本帳沒有共同身分。作者原話也只在 concept 的 `raw_inputs`，Review 沒有位置放。

## Decision

Review.Document 是唯一決策帳本，concept 的時間軸是它的投影。

- 作者原話進 `Review.Document.raw_inputs`（`RawInput { id, at, text, source? }`），逐字、只追加。
- 候選進 `candidates`，以 `from_raw_input_ids` 指回原話；`reason` 記 AI 為什麼提；`content` 是內容本體。
- 接受與否決不沿用候選的 id：決定用自己的 id，另以 `candidate_slug` 指回候選；候選留在 `candidates` 當歷史，一個候選最多一個決定，重複決定是錯誤，不是覆寫。`review.js decide` 是這條路的唯一寫入：它從候選複製 target 與 content，候選不動。
- 概念檔只留語意中繼資料（`id`、`topic`、`name`、`type`、`subtype`、`status`）與 `review_id`。`settings-compile` 從帳本投影 accepted／candidate／rejected，概念檔若仍帶 phase 清單直接拒絕。已決定的候選不再以 candidate 身分編譯：投影排除被 accepted／rejected 的 `candidate_slug`，否則同一個 effect 會進編年史兩次。
- `review.js append --to raw-input|candidate|accepted|rejected` 是 AI 的唯一寫入路徑；`accepted` 只有作者能編輯或撤回。
- `review.js context` 組生成前 context（較早原話、這次原話、已接受、已否決），`review.js check` 驗證 schema 之外的兩條不變量：四份清單 id 唯一、候選的原話引用可解析，`review.js pool` 投影每個 target 的候選、已接受池、已否決與 current（最後一個 accepted）。
- Review 的採用者從 world、scene-plan、Character.Profile 擴到 faction、premise、synopsis、prose-style、visual-setting、image-prompt-set，以及大綱（book-outline 與 volume-outline，由 `outline_migrate.js` 接線）。鑄帳本 id、建帳與核對的單一實作是 `shared/scripts/review-ledger.js`，bible 與 outline 都走它。文件被拒絕寫入（conflict）時不建帳本。
- `.story/candidates` 的檔案形式歸 `oh-story/candidate/v1`（`candidate.schema.json`），review module 只留帳本條目 `Candidate`；`Candidate.Document` 不再重複定義，候選檔的 `text` 也維持原名字。
- 編年史是投影，住自己的目錄：分類檔在 `settings/<category>/chronicle/<topic>.json`，全書檔在 `settings/world/chronicle/YEAR_MON_DATE.json`。`settings/world/<id>.json` 是作者的世界文件，兩者不得共用路徑。
- `decision.js` 只剩審核帳本的 Decision 視圖；概念與提案的舊 adapter 隨各自的呼叫者移除。

另一個方案 B 是兩本帳分工：Review 管提案決策，Concept 管時間軸，以 `phase_id`／`origin_candidate_id` 對帳。B 保留兩個聚合邊界（subject 對 topic），但要維護對帳驗證器，且作者手改 concept 時仍有第二個寫入者。

選 A 的理由：身分只有一份、寫入只有一條路、否決記憶自動可用，且符合「通用容器優先」與讀寫分離。選 B 的唯一條件是：投影等價測試失敗，且差額的 phase 全都是作者直接編輯、沒有原話也沒有候選；那時才承認兩個寫入者。

## Alternatives considered

- B（兩本帳、共用身分）：暫不選，理由是對帳程式與第二個寫入者。
- 每個 kind 各自一個 `status` enum：拒絕，同一生命週期四套字彙，且回答不了被否決的原文是什麼。
- 整段 event sourcing：暫不，append-only 的原話加 accepted／rejected 已足夠。
- 在概念檔保留三個清單當快取：拒絕，快取就是第二個真相；投影在記憶體中重建，不落盤。

## Consequences

- 帳本與實際文件分叉。緩解：投影有漂移檢查，且只有一個寫入者。
- 候選與 accepted 重複保存內容。替代方案是指標，但 accepted 被作者編輯後就失去原始紀錄；先接受重複。
- `raw_inputs` 永久累積會撐大 context。上限或摘要策略是使用者的決定，不由 schema 寫死。
- 舊書的概念檔要人工把三個清單搬進 Review 帳本；沒有遷移腳本。

## Verification

- `pnpm test:scripts`：1364 pass，0 fail。
- `pnpm test:ael`：78 entities，0 errors，0 warnings，350/350 symbols covered。
- `node scripts/sync-shared-assets.mjs --check`：exit 0。
- `antqueen-chronicle` fixture：`settings-compile.js check --book .` 輸出 `OK (1 concepts, 5 entries)`，與遷移前的編年史逐位元組相同（check 以 JSON 字串比對磁碟現值）。

來源：`2026-12-16-candidate-accepted-pool.md`、`2026-12-12-proposal-ledger.md`、`2026-12-13-concept-compiler.md`、`2026-12-17-review-ledger-and-snapshot.md`、`2026-12-16-concept-ledger-rules.md`，以及 2026-12-20 的四代理架構評審。
