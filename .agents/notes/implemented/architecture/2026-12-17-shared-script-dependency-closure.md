# Agent Note: shared 腳本的依賴閉包要完整登記

Status: Implemented

## Problem

`book_lint` 會呼叫 `shared/scripts/tracking_commit.js` 做 J007 的派生視圖檢查，但 shared 版缺少三個同層依賴：`wordcount_core.js`、`trigger_log.js`、`sim-core.js`。它們只存在於 consumer skill 的 `scripts/`，所以從 shared 執行時是 `MODULE_NOT_FOUND`，J007 永遠是 error，而且錯誤訊息看起來像書的資料壞了。

同時，這三個檔案在 `story-import`、`story-long-write`、`story-review` 都有副本，卻仍被 git 追蹤；專案規則說 shared 資產的 consumer 副本是產生物，必須忽略、不可提交。宣告成 shared 之後，這個矛盾就浮現。

## Decision

- 把 `wordcount_core.js`、`trigger_log.js`、`sim-core.js` 收進 `packages/knowledge/oh-story/shared/scripts/`，在 `shared/manifest.json` 登記 consumer 為 `story-import`、`story-long-write`、`story-review`。
- 三份來源在登記前已確認 md5 完全相同，因此 shared 是唯一來源，不是第四份實作。
- `.gitignore` 加上這三個檔案的 consumer 副本樣式，並用 `git rm --cached` 取消追蹤既有的九個副本（檔案留在磁碟，由 `assets:sync:shared` 重新產生）。
- 不保留「shared 版 tracking_commit 沒有依賴也能跑」的假象，也不把依賴改成延遲 require。

## Alternatives considered

- 讓 `book_lint` 改呼叫所在 skill 的 `tracking_commit.js`：只有書所在的那個 skill 目錄才是執行位置，shared 版仍是一份跑不起來的原始碼；而且 shared 測試會繼續踩同一個洞。
- 在 `tracking_commit.js` 內用 try／catch 或延遲載入：把缺少依賴藏起來，J007 會變成看似通過或不可解釋的失敗。
- 只修 `wordcount_core.js`：下一個依賴會再爆一次；這次一次算完 require 閉包。

## Consequences

- shared 目錄是唯一被追蹤的來源；consumer 副本不再進版控，部署與 build 必須先跑 `assets:sync:shared`。
- `book_lint` 的 J007 現在是真的檢查，不是工具崩潰；fixture 若有缺章記錄會如實報錯。
- 新增 shared 腳本會改變 key inventory 的程式碼字面位置，`data-md-keys.json` 要重新產生。

## Verification

```bash
pnpm assets:check:shared
pnpm test:scripts
ael check --strict --depth
```
