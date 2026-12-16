# Agent Note: Candidate, rejection and accepted pool

Status: proposed

## Problem

`./AGENTS.md` 要求每個 kind 的每個段落都支援 candidate → accept／reject → accepted_pool，且被否決的候選要保留原文與理由、下一次生成前注入。目前只有零散的碎片：

- `Candidate.Metadata` 有 `id`、`target`（字串）、`created_at`、`source`；`Candidate.Document` 只多了 `text`，而且是 `additionalProperties: true`。結構化的候選（一個 faction、一條 tracking 記錄）沒有正式欄位。
- `Rejection` 只有 `reason` 與 `at`，沒有指回被否決的候選，也沒有保留原文。
- 沒有 `accepted_pool` 這個型別。各 skill 各自用 `status` enum 表達生命週期：`draft|finalized|deprecated`、`open|resolved|retired`、`planted|advanced|paid|abandoned`、`kept|leaked|exposed`。同一個概念四套字彙。
- 被否決的候選沒有記憶，下一次生成可以若無其事地再提一次。

## Proposal

一個可重用的段落契約，套用到所有 kind：

- `candidate`：`Candidate.Metadata` 加上 `content`（任意 JSON，取代只能放字串的 `text`；散文仍可放 `text`）。候選不改目標文件。
- `decision`：`Candidate.Decision { outcome: accepted|rejected, decided_at, by, reason? }`。一個候選最多一個 decision。
- `rejection`：否決時保留 `Candidate.Rejection { candidate_id, reason, at, content }`，`content` 是被否決的原文，逐字保留。
- `accepted_pool`：已接受的條目，`Accepted.Entry { id, target, accepted_at, content }`。接受的條目沿用候選的 `id`，來源不會斷。
- `pending`：沒有 decision 的候選，由 `candidates` 減去 `accepted_pool` 與 `rejected` 推導，不另外存。

不變量：

1. 一個候選最多被決定一次；重複決定是錯誤，不是覆寫。
2. 否決不刪內容：`rejection.content` 與候選原文相同。
3. `accepted_pool` 不可能含有被否決的 id。
4. 重新生成不清除 `rejected`；下一次生成前把它注入。
5. `accepted_pool` 是該段落已接受值的唯一權威；`candidates` 與 `rejected` 是歷史。
6. 接受是冪等的：同一個 id 與內容重複接受，pool 不變。

套用的 subject（依 `./AGENTS.md`）：World、Character、Faction、VolumeEvents、Sequence、Chapter、Item、Trait、Skill。`Trail` 我讀作 `Trait`。

## Alternatives considered

- 每個 kind 各自一個 `status` enum（現況）：拒絕。同一個生命週期四套字彙，且無法回答「被否決的原文是什麼」。
- 單一 `status` 欄位放在條目上：拒絕。它允許同時 accepted 與 rejected，也丟掉理由。
- 把整個段落 event-sourcing：暫不。`accepted_pool` 加 `rejected` 已經能回答作者的問題，成本更低。

## Risks

- pool 與實際文件可能分叉。緩解：單一寫入者，並檢查文件現值等於最後一個 accepted 條目。
- 同時存候選與 pool 會重複內容。替代方案是指標，但 pool 條目被編輯後就失去原始紀錄；先接受重複。
- 一次套十個 kind 的 diff 太大。先做 `chapter-card` 的 `scene`，用它證明契約，再推廣。
- `Candidate.Document` 從 `text` 改成 `content` 會動到既有讀取端；先 grep 再改，不要留相容別名。

## Verification

尚未實作。實作後的驗證會是：每個 kind 的合法候選、重複決定被拒、否決保留原文、pool 冪等，以及 `pnpm test:candidate`、`pnpm test:proposal`、`ael check --strict --depth`。

來源：本次對話的資料契約討論（2026-12-16）。
