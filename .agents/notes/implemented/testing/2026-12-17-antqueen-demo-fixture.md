# Agent Note: 蟻后的前夜 測試書 fixture

Status: Implemented

## Problem

`scripts/demo-fixtures/story/` 目前只有一本現代格式的示範書。模組測試需要第二本書，而且要有完整的追蹤狀態（角色、伏筆、時間線、逐章記錄）與對應正文，才能測 checkpoint、條目檔、manifest 與讀取端。

來源是 `/Users/cnliu/project_cn/github.work.novel.antqueen_2029/蟻后的前夜/`：一本 R-18 日式長篇，正文、舊版追蹤（`追踪.old`）與新版章節（第 21 章之後）並存。整本約 1.3 MB、104 個檔，直接複製進 repo 太大，也包含與追蹤狀態不一致的新章。

## Decision

`scripts/demo-fixtures/story/蟻后的前夜/` 是修剪後的一致切片：

- 正文：只留 `正文.old/` 的第 1 至 13 章，放進 `chapters/`。丟掉第 21 至 26 章，因為追蹤狀態只到第 13 章，留著會出現「有正文、沒有狀態」的不一致。
- 追蹤：`追踪.old/` 的內容搬到正式目錄名：`_tracking-state.json`、`context.md`、`foreshadow.md`、`timeline/author-truth.md`、`timeline/reader-known.md`、`characters/<名>.md`、`records/ch-NNN.md`。
- 丟掉：`_旧追踪存档/`（舊追蹤的備份）、`正文.old/` 的重複目錄名、空的 `outline/` 與 `settings/`。
- 舊欄位正規化：角色快照的 `knowledge` 併入 `beliefs`，時間線事件的 `reader_knowledge` 併入 `reader_belief`。這是舊版產物的欄位名，不是新設計。
- 用 `tracking_commit.js sync-views --apply` 遷移成 checkpoint 加 manifest：主帳只留位置、修訂與帳簿，活狀態寫進 34 個條目檔。
- 內容維持來源的 R-18 日式成人小說；依 repo 規則，書中動作者都是成年虛構角色。

## Alternatives considered

- 整本複製：1.3 MB、104 檔，且新章與追蹤狀態不一致，對模組測試沒有好處。
- 只留 3 章：追蹤狀態是第 13 章的結果，只留 3 章會讓狀態與正文脫節。
- 另外編一本新書：失去真實長篇的資料形狀（多角色、多伏筆、日文名、R-18 段落），測不到真實輸入。

## Consequences

- fixture 與來源書的第 13 章狀態綁定；來源更新時要重新切片並重跑遷移，不是逐檔同步。
- 書中保留 R-18 內容與日文角色名，測試不得對內容做道德或語言過濾。
- 沒有 `outline/` 與 `settings/`，所以只適合追蹤層與讀取端的模組測試，不是完整書目 lint 的 fixture。

## Verification

- `node --test scripts/tests/demo-fixture-antqueen.test.mjs`：4 pass。
- `tracking_commit.js check --project scripts/demo-fixtures/story/蟻后的前夜 --strict`：exit 0，無 drift。
- `loadState`：第 13 章、state_revision 27、6 角色、12 伏筆、16 事件、34 條 manifest。

## Later addition

`scripts/demo-fixtures/story/antqueen-checkpoint/` 是同一來源群組的最小 checkpoint（2 角色、1 伏筆、1 事件、1 派閥、1 世界觀、1 章），供 `scripts/tests/helpers/book-fixtures.mjs` 的情境套件使用；`蟻后的前夜/` 保留為遷移起點，不再被 kit 當基底。
