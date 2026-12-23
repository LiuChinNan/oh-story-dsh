# Agent Note: tracking 擁有 personal state 的寫入（第一階段）

Status: Implemented

## Problem

`tracking/personal/<x-tag>.json` 是 story-sim 的 CK3 角色狀態，但 story-sim 直接寫它，而 story-proposal 的 target registry 把 `tracking.personal` 標成 `tracking: true`（只能由 tracking_commit 寫、accept 一律拒絕）。實況與規格互相矛盾：`loadState` 完全不讀 personal，manifest 不登記它，`book-lint` 卻是拿 story-sim 的 `check-state` 驗它。結果是同一份 canonical 狀態有兩個寫入者，沒有決定記錄，也沒有漂移檢查。

製作人 2026-12-24 裁定方案 A：tracking 擁有它，之後再把它併進章節交易。

## Decision

- `tracking/personal/` 是 tracking 的條目：`loadState` 只透過 checkpoint manifest 信任它們（沒有 manifest 行或摘要不符就不載入），`checkProject` 回報未提交、摘要不符與遺失的條目。
- `tracking_commit.js personal propose --project --input STATES.json [--transaction-id ID]`：每個角色狀態成為該角色 Review 帳本的候選。帳本優先用文件 `review_id` 指到的那一本（一個實體一本帳），沒有連結才鑄 `tracking-personal:<x-tag>`。預設交易 id 是 `p<through_chapter>-r<state_revision>`，冪等（重複提整筆拒絕）。
- `tracking_commit.js personal apply --project --input FRAGMENTS.json`：沿用 Review 的權威規則（已接受與未決可投影，被否決、未見過、或內容被手改的片段一律拒絕），在寫入鎖內寫 `tracking/personal/<x-tag>.json` 並更新 manifest 與 checkpoint（一個原子提交點）。它不推動主帳的 `state_revision`，所以不會讓章節草稿過期。
- `tracking_commit.js personal adopt --project`：一次性遷移，把既有 personal 檔登記進 manifest；已登記且摘要相同是 no-op，摘要不同則拒絕，不覆蓋漂移。
- CK3 語意（schema、特質、技能）仍由 story-sim 在 propose 前驗證；tracking 只驗結構與身分（`character_id` 是 x-tag、等於檔名、`through_chapter` 是整數、`history` 是陣列）。

## Alternatives considered

- 方案 B（story-sim 擁有 personal，改 registry 並由 story-sim 走 Review）：製作人拒絕，選 A。
- 另外建一個 personal 專用 DB 或帳本：拒絕。一個事實只有一個家，personal 就在 tracking/ 下。
- 把 personal 併進章節交易：製作人明說留到之後的階段。

## Consequences

- 既有 fixture 的 personal 檔原本不在 manifest；已用 `personal adopt` 遷移 4 個目錄（antqueen-living-state、antqueen-sub-module-character／simulation／social），其餘有 personal 卻沒有 checkpoint 的 fixture 未動。
- `sub-book.mjs` 的熵斷言改成：既有 kind 的計數仍是硬斷言，personal 的數目由該 fixture 的檔案數決定且與 manifest 一對一。
- `story-sim.js` 的三處 personal 寫入（`replay --write`、`derive`、`plan apply`）改成呼叫 `personal propose` 再 `apply`：製作人 2026-12-24 裁定「自動投影」。候選留在帳本，工具立即投影，互動流程不變。這也修掉一個舊不一致：`plan apply` 原本以 `character_slug` 另寫一個檔，留下 x-tag 檔不動；現在一律寫 `<character_id>.json`。

## Verification

- `scripts/tests/tracking-personal.test.mjs`：6 pass，涵蓋 propose 不動 tracking、apply 寫檔與 manifest、主帳修訂不動、冪等拒絕、否決拒絕、手改拒絕、未見片段拒絕、adopt 冪等與漂移拒絕。
- 完整 `pnpm test:scripts`：1616 pass、0 fail。
- `ael reconcile`：0 divergence、0 absence；`ael check --strict --depth`：0 errors。

來源：`2026-12-23-propose-apply-program.md`，以及 2026-12-24 的製作人裁定。
