# Agent Note: antqueen-* fixture 逐檔按現行契約重建

Status: Implemented

## Problem

`scripts/demo-fixtures/story/` 的 antqueen-* fixture 是在多輪契約前進之前建立的，漂移逐檔累積：世界/勢力設定帶著以 slug 鑄的帳本連結或悬空 `review_id`；個人狀態帶著已不存在的 `secrets` 欄位；追蹤派生視圖與主帳不同步（antqueen-modules 的 README 宣稱 strict check exit 0，實測已出現 13 條 drift）。逐檔重建已在前兩案（antqueen-trimmed、antqueen-world，見 2026-12-20-antqueen-trimmed-rebuild）完成，本案接續其餘各檔。

## Decision

逐檔一個 commit，一律走 repo 自己的工具重產，不手寫 id、不手改生成值：

- 設定檔與 Review 帳本：`bible.js migrate`（有 md 來源時）或 `review-ledger.js` 的 `attachReviewRef`/`writeReviewLedger`（JSON-only 的借來檔案）；id 為 `mintXTag`/`mintLedgerId` 的現場結果。
- 追蹤層：`tracking_commit.js sync-views --apply` 由主帳重建條目檔與派生視圖；`check --strict` 須無 drift。
- 個人狀態：按 `oh-story/module/character/v1` 的 `$defs.Character.State` 修正（移除 `secrets` 等現行不存在的欄位）。
- 舊 id 與舊檔直接刪除，不留相容別名；fixture README 記錄出處與新舊對照。
- 合成性（非 raw 書切片）的 fixture 不硬造來源，跳過並在回報中列名。

## Alternatives considered

- 逐檔手工補欄改 id：與工具輸出再次漂移，重複 2026-12-20 前兩案的成因。
- 一次大 commit 重建全部：單一 checkpoint 太大，無法逐檔驗證「重建前後只差契約漂移」。

## Consequences

- 各 fixture 的 README 成為該檔的出處與驗證紀錄；來源書更新時按 README 指令重跑，不逐檔同步。
- 順帶記錄一個既有工具缺陷（未修，不在本案範圍）：`shared` 與 `story-import` 兩份 `book-lint-rules-j.js:99` 引用未定義的 `SPEC_LANGUAGES`（自 `8d9200a6` 起在 main 上即如此），帶 `spec_language` 的 `.story/config.json` 會讓 `book_lint` 拋 ReferenceError。antqueen-modules 的 lint 結論因此暫記為「待工具修復後重驗」。

## Verification

- 各 fixture 的定向驗證（`bible.js migrate` 冪等 `unchanged`、`review.js check`、`tracking_commit.js check --strict` 無 drift、schema 驗證 OK）與 `pnpm test:scripts`、`pnpm test:ael`、`node scripts/sync-shared-assets.mjs --check`、`pnpm audit:naming`、`pnpm docs:api:check` 逐 checkpoint 執行，結果見各 commit 說明與最終回報。

來源：fixture-rebuild 分支上的逐檔重建 commit。

## 逐檔結果（2026-12-20 本輪）

- 重建（有改動、各有 commit）：antqueen-modules（84a58152、a444edb1）、antqueen-intimacy（4f2a469a）、antqueen-simulation（f320a37e）、antqueen-tracking-replay（5617d814，另修該測試三處空轉的 `$defs` 綁定）、antqueen-living-state（a4966cb0）、antqueen-faction-effects（91474994）、antqueen-checkpoint（1980a218）。前兩案見 2026-12-20-antqueen-trimmed-rebuild。
- 稽核後現行契約即合、未改動（無 commit）：antqueen-beat-triggers、antqueen-chronicle、antqueen-narrative、antqueen-proposal、antqueen-storyboard、antqueen-arc-trimmed。逐檔證據：設定／大綱／sequence／storyboard／chapter-cuts／candidate／proposal／book-config／knowledge-concept／topic-chronicle／chronicle-projection 全部通過現行 schema；帳本連結（chronicle 的 concept 帳本依 knowledge 契約以文件 id 共號）通過 `Review.Document`；`plot-event:E017` 是 `Ref`（非 Slug），大寫不違約。
- 跳過（不在本次來源定義內）：plan-b-knowledge-demo、plan-b-knowledge-demo-typed、trick-narrative-demo、成年向示範、让你管账号，你高燃混剪炸全网（合成素材，非該 raw 書切片）；`蟻后的前夜/`（其內容是書根工作副本的正文與舊追蹤，不在 `wiki-root/raw/` 子樹下；且其追蹤 `check --strict` 無 drift、條目檔全部通過現行 schema，本來也無需改）。
