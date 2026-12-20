# Agent Note: tracking 提交走 Review，立即投影即自動接受

Status: Implemented

## Problem

`2026-12-20-tracking-transaction-ownership.md` 的目標是「一個檔案一個寫入者」：tracking 的變更先成為 Review 候選，作者決定後，只有一個投影器在鎖內寫主帳。當時只完成 propose 與 apply 兩塊，主帳仍有直接寫入路徑：

- `storyctl.js chapter commit` 直接呼叫 `tracking.applyTransaction`。
- `proposal-adopt` 也直接呼叫它。
- `tracking_commit commit` 仍是直接寫入命令。

還有一個未定的政策：tracking 候選在章提交後要不要立即投影。若要，投影就等於自動接受，與 `2026-12-20-proposal-and-review-ledgers.md` 原本「候選不自動接受」相反。

## Decision

製作人於 2026-12-21 裁定：立即投影，即自動接受。

- 新增 `commitThroughReview(project, document)`：在同一個寫入鎖內，先 propose 每實體片段，再把每個候選立即寫成一筆 accept 決定，最後 join 片段並用 prepared 交易投影主帳。
- `tracking_commit commit`、`storyctl chapter commit`、`proposal-adopt` 都改走這條路。
- `tracking_commit apply --input` 保留：它只投影已被接受的片段，是 Review 決定的唯一投影器。它不信任輸入：每個實體片段都要在該實體帳本裡找到對應的已接受決定，且內容逐欄相同，否則拒絕，一個檔案都不寫。
- `projectDocument` 分開預覽與落盤：預設仍讓未決候選預覽（`source` 會標 `candidate`），但 `--out` 與 `proposal accept` 傳 `includeCandidates: false`，只有 accepted 能寫進正式文件。
- 合併後再驗一次跨實體規則：delta 宣告某個核心角色改變時，join 後的片段必須帶那個角色的快照（或同一筆交易 retire 它）。部分接受不能留下「delta 說改了、快照沒接受」的狀態；原始交易在 `normalizeDelta` 已驗過，prepared 交易跳過那裡，所以在 `mergeTransaction` 重述。
- 候選與決定都留在帳本：立即接受不刪候選，作者之後仍可否決或編輯那筆決定。

## Alternatives considered

- 只改 `storyctl`，其他呼叫端不動：拒絕。主帳仍有第二個寫入者，等於沒拆。
- 投影時直接讓候選生效，不寫決定：拒絕。`accepted` 不再是唯一權威，作者也分不清哪一筆是暫定。
- 維持「候選不自動接受」，章提交後等作者審：拒絕。`last_committed_chapter` 會停在作者審完之前，章流程走不下去。

## Consequences

- 每次章提交會為每個受影響實體留一筆候選與一筆決定；帳本數量與條目量上升。
- 重新提交同一交易仍會被 propose 的冪等檢查拒絕；`proposal-adopt` 由自己的 journal 恢復，`storyctl` 靠 `expected_state_revision` 與既有 delta 檢查。
- 作者事後否決一筆已接受的決定，不會自動回滾已投影的主帳；那是作者改 accepted 的權限，不是工具的重播。
- `applyTransaction` 仍是低階寫入函式，但對外只剩 `apply` 與 `commitThroughReview` 兩條路，且都在同一把鎖內。

## Verification

- `pnpm test:scripts`：1470 pass，0 fail。
- `pnpm test:unit`：304 pass；`pnpm test:contract`：23 pass。
- `pnpm typecheck`：exit 0。
- 新增 `tracking-propose.test.mjs` 的「immediate projection is auto-accept」：比對走 Review 與直接 apply 的 tracking 樹逐位元組相同，並檢查 decisions 的鍵、outcome、seq 與 accepted 視圖。
- 新增 `tracking-propose.test.mjs` 的「Review is the authority over the fragments」：沒有接受決定的片段與手改過的快照都被 `apply` 拒絕，主帳不動。
- 新增 `tracking-propose.test.mjs` 的「a dropped core-character fragment is refused」：red-green 已驗，移除合併後的檢查時這條變紅（Missing expected exception），還原後綠。
- 新增 `review-contract.test.mjs` 的「--out never materializes a pending candidate」：未決候選留在 stdout 預覽，不會寫進 `--out` 的文件。
- `ael reconcile`：0 divergence、0 absence；`ael lock` 接受 `proposeTransaction` 簽章與 verifier 的更新。

來源：`2026-12-20-tracking-transaction-ownership.md`、`2026-12-20-proposal-and-review-ledgers.md`，以及 2026-12-21 的製作人裁定。
