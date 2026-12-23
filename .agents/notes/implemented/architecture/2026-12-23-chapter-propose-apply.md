# Agent Note: 章工作流的手動管線（chapter propose／apply）

Status: Implemented

## Problem

`2026-12-20-tracking-transaction-ownership.md` 的目標是「一個檔案一個寫入者」。`propose` 與 `apply` 兩個子指令已經存在，`commitThroughReview` 也是 `storyctl chapter commit`、`tracking_commit commit` 與 `proposal-adopt` 的唯一自動入口；但章工作流只有一步版：作者沒有辦法在投影主帳之前看到候選、否決其中一個實體片段，或先確認 tracking 自交易產生以來沒有被動過。寫作流程的文件因此只能說「提交」。

## Decision

- `storyctl chapter propose`：跑與 `commit` 相同的品質關卡（ack、字數帶、blocking findings），把交易變成每實體一筆 Review 候選，並把 `header` 與全部實體片段存進章工作目錄的 `fragments.json`（`{schema_version, transaction_id, chapter, state_revision, fragments}`）。`tracking/` 一位元組都不動，`last_committed_chapter` 不前進，工作目錄保留。
- `storyctl chapter apply`：讀 `fragments.json`（或 `--input` 指定的同形檔），在投影前檢查三件事：`state_revision` 與 propose 時相同、本章正文的 wordcount 記錄仍是最新的（`validateCurrentWordcountRecord`）、每個片段仍在 Review 裡且未被否決、未被手改（`requireProjectableFragments`）。通過後以 prepared 交易投影主帳並清掉工作目錄。
- `proposeTransaction` 的公開結果多一個 `fragments`（實體片段陣列）：呼叫端要留的不只是 header，header 自己說不出有哪些實體。
- `storyctl chapter commit` 與 `accept-current-length` 保留一步版：`2026-12-21-review-projection-merges-candidates.md` 的裁定仍成立（候選直接投影，reject 是否決），所以預設流程不變；兩步版是給要中途審查或否決的章節。
- storyctl 的 `chapterWorkDir` 改為委派 `tracking` 模組的版本：工作目錄的規則是 `.story/work/ch-NNN`，舊的 `第NNN章` 只在它已存在而 `ch-NNN` 不存在時當 fallback。原本 storyctl 自己的實作只認舊路徑，導致提交後清不掉新的工作目錄。

## Alternatives considered

- 把 `chapter commit` 直接改成只 propose，強制所有章節走兩步：暫不。它反轉 2026-12-21 的裁定，該裁定的理由是 `last_committed_chapter` 會停在作者審完之前；要反轉是製作人的決定，不是實作的副作用。
- 讓 `apply` 丟掉被否決的片段再投影：拒絕。`apply` 是投影器不是決策者；被否決的片段要重新 propose，否則「否決」會靜默變成「略過」。
- 另寫一套章節專用的片段檔格式：拒絕。`fragments` 就是 `joinFragments` 的輸入，格式與 `tracking_commit apply --input` 相同，只多一層 metadata 檔。

## Consequences

- 想中途審查的章節多一個工作目錄檔（`fragments.json`），`apply` 成功後隨工作目錄刪除。
- tracking 或正文在 propose 之後改變時，`apply` 會拒絕；作者要重新 propose。
- 一步版與兩步版的結果必須逐位元組相同，這是測試的不變量。

## Verification

- `node --test scripts/tests/chapter-propose-apply.test.mjs`：4 個，全綠。涵蓋 propose 不動 tracking、apply 與一步 commit 逐位元組相同、state_revision 變動被拒、正文變動被拒、被否決片段被拒。
- 既有追蹤測試：`tracking-propose`、`tracking-subjects`、`tracking-commit-modules`、`tracking-manifest` 共 36 個，`review-contract` 49 個，全綠。
- `ael reconcile`：0 divergence、0 absence。`ael check --strict --depth`：通過。

來源：`2026-12-20-tracking-transaction-ownership.md`、`2026-12-21-review-projection-merges-candidates.md`。
