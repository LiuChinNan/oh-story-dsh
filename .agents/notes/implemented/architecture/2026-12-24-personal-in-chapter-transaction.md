# Agent Note: personal 併進章節交易

Status: Implemented

## Problem

`tracking/personal/<x-tag>.json` 原本只能走獨立車道（`personal propose`／`apply`），或由 story-sim／knowledge_migrate 的自動投影寫入；章節交易本身不含個人狀態。一本書的每章正文快照與個人狀態因此是兩筆交易、兩次提交，也不是同一個可逐章審與否決的物件。製作人 2026-12-24 裁定把它併進章節交易（方案 A 的最後一階段）。

## Decision

- 章節交易輸入新增選填 `personal_snapshots`：鍵為 16 位 x-tag，對映 story-sim 的 `Character.State`。`normalizePersonalSnapshots`（tracking-model.js）危及 `requirePersonStateShape` 只有一份實作，由 personal 車道、章交易與遷移工具共用；tracking 只驗結構與身分，CK3 語意仍歸 story-sim。
- `splitTransaction` 多輸出 `part: 'personal'` 片段；`joinFragments` 重建 `personalSnapshots`；`proposeTransactionLocked` 把它們變成各角色帳本的 Review 候選（優先用文件 `review_id` 指的帳本，否則鑄 `tracking-personal:<x-tag>`），沿用「同一 transaction_id 重提整筆拒絕」的冪等規則。
- `requireProjectableFragments` 對 personal 片段套用相同的 Review 權威規則（rejected／unseen／手改皆拒）。
- `applyTransactionLocked` 在一次 checkpoint 提交內寫入 `tracking/personal/<x-tag>.json` 與其 manifest 列；既有 personal 列由 `personalManifestRows` 保留。standalone `personal propose`／`apply`／`adopt` 與 story-sim 的 `commitPersonalStates` 完全保留，供互動工具使用。
- 文件同步：`tracking-protocol.md` 的逐章交易 JSON 與欄位說明、`docs/DATA-CONTRACT.md` 的 personal 補充層，`tracking-protocol-coverage.test.mjs` 的 `COMMIT_ONLY` 鏡射清單補上新鍵。

## Alternatives considered

- 複製一份 personal 檢查到章交易：拒絕。三份規則會漂移，改為把 `requirePersonStateShape` 移到 tracking-model.js 共用。
- 移除 standalone personal 車道：拒絕。story-sim、npc、knowledge_migrate 依賴它做即時投影。

## Consequences

- 部分接受時丟掉 personal 片段，就是該角色的檔不寫（與既有「每實體片段」的已知代價相同），delta 仍共用。
- personal 條目檔寫在 delta／視圖之後、checkpoint 之前；若寫入失敗，checkpoint 不前進，`check --strict` 會報漂移。

## Verification

- `scripts/tests/chapter-personal-transaction.test.mjs`：6 pass（完整往返與單一 checkpoint 提交、propose 零寫入、否決拒絕、手改拒絕、7 種壞資料拒絕、storyctl 與直接 apply 逐位元組等價）。
- 完整 `pnpm test:scripts`：1664 pass、0 fail。
- `ael check --strict --depth`：0 errors、0 warnings；`sync-shared-assets --check` exit 0。

來源：`2026-12-24-tracking-owns-personal-state.md`、`2026-12-24-import-per-chapter-tracking.md`，以及 2026-12-24 的製作人裁定。
