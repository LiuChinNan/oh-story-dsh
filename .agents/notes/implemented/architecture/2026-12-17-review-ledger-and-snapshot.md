# Agent Note: Review 主帳與 Snapshot 內嵌副本

Status: Implemented

## Problem

`Review` 原本是每個設定文件 `sections.review` 的內嵌片段。同一個候選同時存在 `.story/proposals/` 與文件的 `sections.review`，是兩份表示；`Character.Profile` 因此依賴 review module。要跨文件查「這個候選被誰否決」只能逐份打開文件。Snapshot 也沒有記錄卷邊界的審核狀態。

## Decision

Review 是獨立主帳 `Review.Document`，存在 `.story/reviews/<id>.json`。設定文件只存 `review_id: review:<id>`；`Character.State` 也帶同一個 `review_id`。Snapshot 在卷邊界讀取主帳，內嵌成一條 `Review` 唯讀副本。

不變量：

1. 主帳是唯一寫入權威；Snapshot 的副本只讀。
2. 一個候選在三份清單中最多出現一次。
3. 文件不內嵌整本帳，只存 id。

## Alternatives considered

- 保持內嵌：兩份真相，且 `Character.Profile` 依賴 ledger。
- 兩者都留：更糟，遷移期間就有三個來源。
- 全域單一帳本不分文件：失去 subject 歸屬，也回答不了「這份文件被否決了什麼」。

## Consequences

- 讀角色卡要多一跳。
- Snapshot 變大，但換來可重播的卷邊界狀態。
- `review.js` 的 CLI 從 `--file` 改成 `--review`，並新增 `create`。
- 所有 `sections.review` 的採用者都要遷移，不留相容層。

## Landing

- `bible.js` 在寫入設定文件時，為 character 與 world 鑄一個 x-tag 帳本 id（`mintXTag("reviews.id", kind + ":" + document.id)`），缺檔時建立 `.story/reviews/<id>.json`，並在文件寫 `sections.review_id = review:<id>`。既有帳本只核對 id 與 subject，不改寫三份清單。
- `story-sim.js` 的 `personFromSettings` 與 `mergeSettingsIntoPerson` 把 `sections.review_id` 帶進 `Character.State.review_id`；設定沒有連結時不清掉既有值。
- `snapshot.js` 依 `state.review_id` 讀帳本（或 `--review` 覆寫），內嵌一條 `Review` 唯讀副本。
- `checkBible` 驗證帳本存在、id 與 subject 相符；`Review.Document` 在寫入與讀取時都以 core schema 驗證。

## Verification

- `pnpm test:review`：25 pass。
- `pnpm test:schemas`：3 pass。
- `node --test scripts/tests/snapshot-projection.test.mjs`：32 pass。
- `node --test scripts/tests/decision-mapping.test.mjs`：15 pass。
- `pnpm test:scripts`：864 pass，0 fail。
- `pnpm lint`：exit 0。
- `ael check --strict --depth`：0 errors，0 warnings。
