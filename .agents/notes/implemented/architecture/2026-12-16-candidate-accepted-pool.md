# Agent Note: Concept ledger, candidate and accepted pool

Status: Implemented

## Problem

`./AGENTS.md` 要求每個 kind 的每個段落都支援 candidate → accept／reject → accepted_pool，且被否決的候選要保留原文與理由、下一次生成前注入。目前只有零散的碎片：

- `Candidate.Metadata` 有 `id`、`target`（字串）、`created_at`、`source`；`Candidate.Document` 只多了 `text`，而且是 `additionalProperties: true`。結構化的候選沒有正式欄位。
- `Rejection` 只有 `reason` 與 `at`，沒有指回被否決的候選，也沒有保留原文。
- 沒有 `accepted_pool` 這個型別。各 skill 各自用 `status` enum 表達生命週期：`draft|finalized|deprecated`、`open|resolved|retired`、`planted|advanced|paid|abandoned`、`kept|leaked|exposed`。同一個概念四套字彙。
- 作者的原話與 AI 的提案混在一起，下一次生成看不到上一次被否決的歷史。

相關的既有設計（這份筆記只補差額，不重定義它們）：`story-concept/references/data/concept.schema.json` 已有 `user_prompts`、`accepted_items`、`rejected_items`、`current_proposal`；`2026-12-13-concept-compiler.md` 已定概念檔是唯一來源、rejected 永不編譯；`2026-12-12-proposal-ledger.md` 已有 typed target、逐 item accept／reject、`pool`、否決記憶與 `context`。真正的差額是：concept 的 `Concept.Phase` 以時間範圍識別，proposal 的 item 以 id 識別，兩本帳沒有共同身分；`user_prompts` 只存來源指標，不存原文。

## Proposal

一個概念是一份 append-only 的帳本，存在書內，例如 `settings/world/concept/<topic>.json`。作者的原話是正本，AI 的提案是衍生物。

- `Concept.Document { schema_version, kind: "concept", id, topic, raw_inputs, candidates, accepted, rejected }`。
- `RawInput { id, at, text, source? }`：作者的原話，逐字保留，只追加，不改寫，不刪除。
- `Candidate { id, target, content, reason, from_raw_input_ids }`：AI 的提案。`content` 是任意 JSON，不是只能放字串。候選不改目標文件。
- `Decision`：accept 或 reject。一個候選最多一個決定。
- `Accepted { id, target, accepted_at, content }`：接受後進 accepted pool，沿用候選的 id，來源不會斷。
- `Rejected { id, target, rejected_at, reason, content }`：否決後進 rejected，`content` 逐字保留。
- 生成前的 proposal context 由四樣組成：舊的 raw inputs、新的 raw input、accepted items、rejected history。生成後把新的 candidates 寫回同一份文件。

不變量：

1. 一個候選最多被決定一次；重複決定是錯誤，不是覆寫。
3. `accepted` 不可能含有被否決的 id。
5. `accepted` 是該段落已接受值的唯一權威；`candidates` 與 `rejected` 是歷史。

不變量 6（接受是冪等的）被否決：同一個候選第二次接受是重複決定，依不變量 1 直接報錯，不當成無聲的 no-op。

不變量 2（否決不刪內容）與 4（重新生成不清除 rejected）尚未裁決，先不寫進契約。

套用的 subject（依 `./AGENTS.md`）：World、Character、Faction、VolumeEvents、Sequence、Chapter、Item、Trait、Skill。`Trail` 我讀作 `Trait`。

2026-12-16 落地：通用片段叫 `Review`，內容是 `candidates`（`Candidate.Metadata`）、`accepted`（`Candidate.Accepted`）、`rejected`（`Candidate.Rejected`）。`Candidate.Accepted` 有 `id`、`target`、`accepted_at`、`content`；`Candidate.Rejected` 另有 `rejected_at` 與 `reason`，並保留 `content`。三個 builder 各加一個選用的 `sections.review`：`world`、`scene-plan`，以及 core 的 `Character.Profile`。唯一的 AI 寫入工具是 story-proposal 的 `review.js append`；同一個 id 不得跨 `candidates`、`accepted`、`rejected` 重複。`concept.schema.json` 的 `accepted_items`／`rejected_items`／`current_proposal` 是概念檔的既有實作，先不動，等 Review 在三個 builder 站穩再談是否收斂。

落地後的修正（2026-12-16 再對帳）：`Review` 與 `Candidate.Metadata`、`Candidate.Accepted`、`Candidate.Rejected` 現在歸 `review` module，不是 `kernel`，也不是 `production`。原本只把 `Review` 放 production 是為了讓 kernel 維持 sink，但那只掩蓋了分類錯誤：整個候選語彙是通用的，`Candidate.Document` 才是檔案產物。`d3216cc` 新增 review context，`2be69e4` 把 context 正名為 module；`module-edges` 仍 3 pass。`Candidate.Document` 目前還在 `production`，這是待拆的 aggregate 缺口。`content` 的 L004 豁免被接受，因為它是邊界上的通用 payload，形狀由目標段落的 schema 決定；`body` 與 `document` 都會與既有欄位相撞。豁免有範圍與退出條件，寫在 core 的 `x-naming-allow`。

## Alternatives considered

- 每個 kind 各自一個 `status` enum（現況）：拒絕。同一個生命週期四套字彙，且無法回答「被否決的原文是什麼」。
- 單一 `status` 欄位放在條目上：拒絕。它允許同時 accepted 與 rejected，也丟掉理由。
- 把整個段落 event-sourcing：暫不。append-only 的 raw inputs 加 accepted／rejected 已經能回答作者的問題，成本更低。

## Risks

- 帳本與實際文件可能分叉。緩解：單一寫入者，並檢查文件現值等於最後一個 accepted 條目。
- 同時存候選與 accepted 會重複內容。替代方案是指標，但 accepted 條目被編輯後就失去原始紀錄；先接受重複。
- raw input 永久累積會撐大 context。需要一個上限或摘要策略，但那是使用者的決定，不是 schema 寫死。
- 一次套十個 kind 的 diff 太大。先做 `chapter-card` 的 `scene`，用它證明契約，再推廣。
- `Candidate.Document` 從 `text` 改成 `content` 會動到既有讀取端；先 grep 再改，不留相容別名。

## Verification

四個型別與 `Review` 已落在 core。驗證是：合法候選、重複決定被拒、否決保留原文、accepted 不含否決 id，以及 `pnpm test:review`、`pnpm test:proposal`、`ael check --strict --depth`。

## Landing

2026-12-22 對帳：`Review` 與四個候選型別已在 review module；`review_id` 指標、`review.js` 的 create／append／decide／context／pool／project／summary／settle／seed，以及 `proposal accept` 對文件 target 走 Review 都已落地。tracking 候選化的待辦統一記在 `2026-12-20-tracking-transaction-ownership.md`，本篇不另追蹤。

來源：本次對話的資料契約討論（2026-12-16）。
