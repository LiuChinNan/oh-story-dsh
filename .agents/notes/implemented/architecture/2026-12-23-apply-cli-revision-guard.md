# Agent Note: apply CLI 接受章節提案記錄並在鎖內核對修訂

Status: Implemented

## Problem

`storyctl chapter propose` 寫出的 `fragments.json` 是一個帶 `state_revision` 的信封，但 `tracking_commit.js apply --input` 只收裸片段陣列。同一份檔案在兩條 CLI 之間不互通，而且手動 apply 沒有任何修訂護欄：作者可以拿舊提案的片段在 tracking 已前進之後投影。

## Decision

- `tracking_commit.js apply` 的輸入可以是片段陣列，也可以是 `{ state_revision, fragments }` 的章節提案記錄。
- 輸入是提案記錄且 `state_revision` 是整數時，它會被當成 `expectedStateRevision` 傳給 `applyTransaction`，在寫入鎖內比對；不符就拒絕，一個檔案都不寫。
- 裸片段陣列的行為不變（沒有修訂可比）。

## Alternatives considered

- 只加一個 `--expect-state-revision` 旗標：可用但容易忘記，而且 storyctl 已經把修訂寫在檔案裡；直接讀檔案更難出錯。
- 強制所有輸入都改成信封：會讓既有的 `tracking_commit apply --input` 呼叫與測試全部要改，而且裸片段在 Review 契約裡仍是一等輸入；拒絕。

## Consequences

- `storyctl propose` 的產物可以直接餵給 `tracking_commit apply`，兩條路徑對同一份提案有同一個修訂判斷。
- 信封裡的 `state_revision` 若被手改，apply 會以「state_revision 已改變」失敗；這是作者可見的錯誤，不是靜默。

## Verification

- `node --test scripts/tests/chapter-propose-apply.test.mjs`：6 pass。新案例把信封的 `state_revision` 改成 99 後 CLI apply 失敗且主帳不前進，再用原信封成功投影。
