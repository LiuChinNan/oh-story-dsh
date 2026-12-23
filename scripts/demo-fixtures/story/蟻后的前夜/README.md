# 蟻后的前夜

從 `../github.work.novel.antqueen_2029/蟻后的前夜` 修剪而來的完整追蹤範例書，用作遷移起點與模組單元測試。

## 保留

- `chapters/`：原稿第 1 到 13 章。
- `tracking/`：對應第 13 章的 checkpoint、manifest、角色／伏筆／時間線條目檔、逐章記錄。
  舊的 `.md` 派生視圖（`context.md`、`foreshadow.md`、時間線兩份）已退役，本書不含，
  要讀狀態跑 `tracking_query.js context`。
- `outline/`：第 1 到 13 章的 `sequence-001.json`（13 個 root beat、逐章 timeline）與 `chapter-cuts.json`（13 個切點，一章一列）。它展示新容器，但不改正文，所以字數帳的 md5 仍對得上。
- 內容維持來源的 R-18 日式成人小說；依 repo 規則，書中動作者都是成年虛構角色。

## 新增的設定層（ derived，非來源檔案）

來源的 `settings/` 是空目錄。本副本新增現行契約形態的設定文件，讓 `antqueen-sub-*`
群組的 fixture 有一份可逐字參照的設定正本。全部由本書第 13 章的追蹤條目與主帳
`context.long_term_constraints` 逐字推導，不引入來源正文之外的世界觀：

- `settings/characters/`：六位主帳核心角色的設定卡（id 即追蹤條目的同一個 x-tag）。
- `settings/factions/`：學生會、江戸氏一族兩張派系卡。
- `settings/world/`：總綱（沿用 `antqueen-world` 的現行契約文件與 review 帳本）、
  校園場域（由長期約束逐條推導）。
- `.story/reviews/`：總綱與江戸氏一族兩份 Review 帳本，id 為 `mintXTag("reviews.id", subject)`。
- `settings/world/chronicle/YEAR_MON_DATE.json`：`settings-compile.js compile` 產出的派生讀模型。

主帳另外移除了 `trigger_position` 根鍵：它不在 `book_lint` J001 允許的根鍵清單內，
留下來整本 lint 必定报错。移除後四項檢查全過：
`tracking_commit.js check --strict` exit 0、`book_lint --strict` 0 error 0 warning、
`settings-compile.js check` OK、`review.js check` 兩份帳本皆 OK。

## 未收

- 第 21 章以後的新章：追蹤狀態只到第 13 章，留著會讓正文與狀態不一致。
- `_旧追踪存档/`：舊追蹤的備份。
- 來源空的 `outline/` 其餘檔案。

## 用途

- 遷移起點：要驗證「舊書如何進新格式」時，這是完整且一致的輸入。
- 模組測試：checkpoint、manifest、條目檔、讀取端與知識報告。
- 不是正文刪節版，也不是最小 fixture；輕量情境請用同群組的 `antqueen-checkpoint`、`antqueen-living-state`、`antqueen-beat-triggers`、`antqueen-faction-effects`。
