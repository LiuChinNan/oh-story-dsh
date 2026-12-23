# Agent Note: adopt 也走 propose→apply，共用模組不再有一步組合

Status: Implemented

## Problem

`2026-12-23-propose-apply-default.md` 把 CLI 的預設切成兩步，但 `commitThroughReview` 仍留在共用交易模組，唯一的使用者是 `proposal-adopt.js`。那是一個工作流專屬的組合住在共用模組裡，下一個讀者仍可能把它當通用預設；而且它在一把鎖內完成提案與投影，外層看不到中間狀態。

## Decision

- `proposal-adopt` 改成兩步：先 `proposeTransaction`，把 `transaction_id`、`state_revision`、`header` 與實體片段寫進 adopt journal 的 `tracking_proposal`；投影前用 `requireProjectableFragments` 確認 Review 仍是權威，再 `applyTransaction(..., { prepared: true, expectedStateRevision })`。
- `applyTransaction` 新增 `expectedStateRevision` 選項，在**鎖內**比對 `state_revision`。兩個步驟各取一次鎖，這個檢查補回原子性：中間有別的寫入就拒絕，要求重跑 adopt。`storyctl chapter apply` 也改用它，原本鎖外的預先檢查只留作快速錯誤訊息。
- 刪除 `commitThroughReview`（函式、export 與它的單元測試）。共用模組只剩 `proposeTransaction`、`applyTransaction` 兩個原語與鎖。`tracking_commit.js` 不再轉出它。
- adopt journal 的 `tracking` 仍只在投影成功後寫入，`tracking_proposal` 是另一個欄位，所以「已套用」的判斷（`state_revision >= journal.tracking.state_revision`）不被提案記錄誤觸。

## Alternatives considered

- 保留 `commitThroughReview` 只加註解：拒絕。這正是被 2026-12-23 裁定切成兩步的同一個一步組合，只是換了位置。
- 把 `proposeTransactionLocked` 與鎖 export 給 adopt，讓它自己在一個鎖內組合：拒絕。那只是把組合搬到 adopt，卻擴大公開介面，比現在更差。
- 不在 `applyTransaction` 加修訂檢查，只靠 adopt 在兩步之間比對：拒絕。那是鎖外的 TOCTOU，正是這次要補的洞。

## Consequences

- adopt 在 propose 與 apply 之間若被其他程序提交，會以「state_revision 已改變」失敗；journal 留著提案，重跑會沿用同一份，不會重複提案。
- 被否決的片段會讓 adopt 停在投影前；作者要用 `review.js` 重新處理。
- `expectedStateRevision` 是 apply 的通用護欄，任何 prepared 交易都能用。

## Verification

- `node --test scripts/tests/chapter-propose-apply.test.mjs`：5 pass，含「修訂護欄在 apply 鎖內」的紅綠案例。
- `node --test scripts/tests/tracking-propose.test.mjs scripts/tests/proposal-adopt-cli.test.mjs`：全綠。
- `ael reconcile` 與 `ael check --strict --depth`：待本工單收尾時跑。

來源：`2026-12-23-propose-apply-default.md`，以及 2026-12-23 的製作人裁定。
