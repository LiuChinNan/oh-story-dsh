# Agent Note: 非正文不再有 .md，狀態查詢走 TrackingQuery

Status: Implemented

## Problem

追蹤狀態有兩份序列化：`_tracking-state.json` 加條目 JSON 是資料，`context.md`、`foreshadow.md`、`timeline/*.md`、`characters/*.md` 是它的 Markdown 視圖。兩份要同步，於是出現 manifest 摘要、視圖漂移檢查與 `sync-views`。同時 agent 以 grep 直接穿過格式讀 `.md`／`.json`，檔案格式一改，工作流程就壞；grep 也答不出「第 3 章時誰知道 F001」。

## Proposal

`markdown 只給正文與大綱`；追蹤狀態只存 JSON，人讀輸出改用查詢：

- `tracking-views.js` 只寫條目 JSON 與 manifest，不再產生任何 `.md` 視圖。舊視圖列入 `RETIRED_VIEW_FILES`，`sync-views --apply` 與 commit 時刪除。
- `tracking-query.js` 是領域服務：`event(id)`、`timeline()`、`promise(id)`、`openPromises()`、`character(id)`、`characters()`、`context()`、`whoKnows(factId)`，全部依 `--chapter` 過濾（`learned_at ≤ chapter`、`reveal_chapter ≤ chapter`）。
- `tracking_query.js` 是薄的 CLI adapter：內部是通用 `query --kind`，對外只暴露少數具名指令（`event`、`open-foreshadows`、`character`、`who-knows`、`context`）。
- 輸出用 `field-block.js` 印成逐欄位區塊，永遠不是表格；`--json` 只給程式與測試，agent 讀文字模式。
- 文件中的 grep／讀 `.md` 指令全部換成對應查詢。

## Alternatives considered

- 保留 `.md` 但改成欄位區塊：仍是第二份序列化，只是換了排版。
- 只做通用查詢：內部夠用，但 agent 要自己組合旗標，容易退化成用查詢做 grep。
- 只做具名指令：對外好用，但每個新問題都要改核心。

分層（通用核心、具名對外）同時避開兩者。

## Risks

- 禁止 grep 是習慣，不是機制；真正的理由是查詢能回答章號與持有者，grep 不能。
- 查詢輸出若沒有上限會重演截斷問題；CLI 以 `--limit` 收斂 timeline。
- 舊書升級前必須先跑 `sync-views --apply` 刪除退役視圖，否則 `requireNoRetiredTrackingPaths` 會拒絕提交。

## Verification

- `node --test scripts/tests/*.test.mjs`：1522 tests，0 fail（含新增的 `tracking-query.test.mjs`）。
- `node scripts/sync-shared-assets.mjs --check`：無漂移。
- `node scripts/build-kind-inventory.mjs --check`：93 kinds，無漂移。
- 文件掃描：`grep -rn "tracking/context.md|foreshadow.md|author-truth|reader-known" packages/knowledge/oh-story --include=*.md` 只剩 `references/data` 的舊資料表。
