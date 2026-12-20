# Agent Note: Review 投影合併 accepted 與 candidates，只排除 rejected

Status: Implemented

本筆記反轉 `2026-12-21-tracking-commit-through-review.md` 的兩個決定：tracking 候選在章提交時自動接受，以及 `--out` 只寫 accepted。

## Problem

前一個筆記把「立即投影」實作成「立即接受」：章提交先寫一筆 accept 決定，再把 accepted 投影出去；`--out` 與 `proposal accept` 也被限成只能寫 accepted。這等於把「顯示」偷換成「同意」，並且逼出一個 `auto_accept` 例外。

製作人的規則是另一件事：一個段落現在的值，是已接受加上尚未決定的候選，只有被否決的條目不投影。接受不是通行證，否決才是。這條規則已經有一個採用者：`settings-compile` 從 Review 投影概念時，本來就只走 accepted 與 candidate，跳過 rejected。

## Decision

- 有效值＝accepted（依 `seq`）再排未決 candidates（依陣列順序）；候選在後，所以候選覆蓋同段落的已接受值。有決定的候選不再以候選身分重複出現，它的值在那一筆決定裡。
- `pool.current` 照同一條規則，並新增 `current_source: accepted | candidate`；`accepted_pool` 仍是單獨的清單。
- `projectDocument` 一律合流；`--out` 與 `proposal accept` 也寫合流值，不再有 accepted-only 的模式。
- `commitThroughReview` 只 propose 再 apply，不寫 accept 決定。
- `tracking_commit apply` 接受已接受或待決的片段，拒絕被否決的片段，以及與帳本內容不同的手改片段。
- 章節正文沒有 `auto_accept` 例外：它和其他段落走同一條合流規則。

## Alternatives considered

- 維持 accepted-only 落盤：拒絕。它讓檔案永遠落後於 AI 的最新提案，作者要先接受才看得到值，而真正的否決反而沒有作用。
- 按時間交錯（candidate 的 `created_at` 對 accepted 的 `decided_at`）：暫不。需要共同時鐘與 tie-break，先用簡單且既有的「候選在後」。

## Consequences

- 檔案會顯示尚未接受的候選值；作者 reject 之後必須重新投影，否則檔案停在舊值。
- `accepted` 不再是唯一權威；不變量改成「rejected 是唯一被排除的結果」。
- 儲存形狀不變（仍然是 `decisions` 映射），所以舊帳本不需要遷移；改變的只是投影與守門。

## Verification

- `pnpm test:scripts`：1472 pass，0 fail。
- `tracking-propose.test.mjs`：commit through Review 不寫決定、且 tracking 與直接 apply 逐位元組相同；apply 接受待決候選、拒絕被否決與手改片段。
- `review-contract.test.mjs`：`pool.current` 以候選優先並標 `current_source`；`--out` 會寫入未決候選。
- `demo-fixture-sub-module-review.test.mjs`：fixture 的 pool 斷言改為候選優先。
- `docs-path-references.test.mjs`：相對連結改以文件所在目錄解析（`15dbba1c` 的 docs 重排曝露的測試缺口）。

來源：`2026-12-21-tracking-commit-through-review.md`、`fe9a7d80`、`6096673d`、`52e34058`，以及 2026-12-21 的製作人裁定。
