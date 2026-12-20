# antqueen-sub-arc-trim：第 009–013 章的完整小型書（大綱截取契約測試用）

來源書：本 repo 的遷移副本 `scripts/demo-fixtures/story/蟻后的前夜/`。本 fixture 是一本
能獨立通過 repo 檢查器的小型完整書：正文、大綱、設定、追蹤、Review 帳本每一層都在，
並把大綱三層（正本 Sequence、切點表 ChapterCut、正文）裁到同一批章號。它示範的是
「小而有界且健全」，不是只有大綱的切片。

## 選定的範圍

第 009–013 章（五章）。選它而不是三章：這五章是來源底账裡參與者最多的一段
（E018–E022 涉及淺倉悠真、白山実咲、筑波班導、江戸冴子四人），而且緊接底账末尾，
主帳在第 13 章的狀態就是書的最新狀態。範圍內另串了一條新增的多章弧
（E023 第 9 章 → E024 第 11 章 → E025 第 13 章），讓截取後的追蹤仍有真正的歷史。

## 一、從來源書裁入（trimmed）

- `chapters/`：第009–013 章正文五份，逐字複製，一個位元都不動（測試做 byte-identity）。
- `outline/sequence-001.json`：只留第 9–13 章的 scene／beat／timeline 列；`id`、
  `plot_event_ref`、`chapter_budget`、`word_budget` 與每列內容逐字沿用。唯一改寫的是
  `parts`：來源那條描述全書，對五章切片不再為真，改寫成一條描述本弧的文字。
- `outline/chapter-cuts.json`：只留 `cut-009..cut-013` 五行，欄位逐字沿用。
- `settings/characters/`、`settings/factions/`、`settings/world/總綱.json`、
  `settings/world/校園場域.json`、`.story/reviews/`：逐字複製來源書同路徑檔。
  來源書的設定層本身是由第 13 章追蹤條目推導的正本，見來源書 README。
- `tracking/` 主帳、條目檔、逐章記錄：取來源書第 13 章那份底账。主帳層不能逐條裁：
  底账要求第 1 到結尾章每章都有 delta（實測：刪掉第 1–8 章的 `wordcount_records` 與
  `records/` 後 `check --strict` 以 `chapter delta 1 is missing` 失敗），所以逐章記錄與
  字數帳留全 13 章，這是「最小健全超集」。條目層同理：manifest 的 MD5 完整性單位是
  整個帳本，抽條目會讓 `loadState` 排除該條並讓 strict 檢查報 drift。
  因此本 fixture 的 N008（斷號 1–8）與 X003（第 1–8 章有記錄無正文）warning 是預期的，
  恰好等於被裁掉的部分。
- 主帳上唯一的機械改動：移除根鍵 `trigger_position`（不在 `book_lint` J001 允許清單，
  來源書同步移除）。

## 二、由 repo 工具產出（derived）

- `tracking/context.md`、`tracking/foreshadow.md`、`tracking/timeline/author-truth.md`、
  `tracking/timeline/reader-known.md`、`tracking/characters/*.md`：`tracking_commit.js
  sync-views --apply` 重繪；零漂移由 `check --strict` 驗證。
- `settings/world/chronicle/YEAR_MON_DATE.json`：`settings-compile.js compile` 產出。
- `tracking/foreshadow/3b1d8d1eaf5cbfc7.json`（F018）的 `status` 欄：寫入時是
  `advanced`＋`ledger_status:"已埋"`，`sync-views` 按「讀取端優先採信 ledger_status」
  把 status 正規化為 `planted`。這是工具的決定，不是本檔的手改。
- 新增條目與新增設定卡的全部 id：`mintXTag` 配發（見下），沒有手寫 hex。

## 三、為熵新增（added，不宣稱是裁入）

一條連貫的多章弧，加一個新角色、一個新派系、一個新世界觀條目：

- 角色 霧崎千夏：`characters.id = mintXTag("characters.id","霧崎千夏") = 111526bb4fc393fa`；
  `settings/characters/kirisaki-minatsu.json`＋`tracking/characters/111526bb4fc393fa.json`，
  並加入主帳 `active_character_names`。
- 派系 放送部：`settings/factions/broadcast-club.json`（id `ea4a85da1a6f122e`）。
- 世界觀 都市伝説：`settings/world/都市伝説.json`（id `69fd286e592ef135`）。
- 事件三筆，分佈在第 9、11、13 章：
  `E023`（海報約定要加播神秘歌曲，hidden）、`E024`（走廊聽見 demo tape，hidden，
  reader belief 寫明讀者從第 11 章知道來源）、`E025`（歌曲是保健室表格的練習帶，
  **revealed**，揭示章 13）。id 皆 `mintXTag("timeline.id", slug)`。
- 伏筆兩筆：`F018`（已埋）、`F019`（**paid／已回收**）。id 皆 `mintXTag("promises.id", slug)`。
- 主帳 `context.continuity_risks` 與 `next_chapter_commitments` 各加一條，與該弧一致。

所有新增文件都照 own 它的 schema 驗證通過（測試逐檔驗證）。

## 熵值（本 fixture 的實際計數，測試斷言）

- 角色：7（追蹤條目與設定卡各 7；含新增的霧崎千夏）。
- 事件：19（16 筆來源 + 3 筆新增；新增弧橫跨第 9/11/13 章）。
- 伏筆：14（12＋2），其中 1 筆已回收（F019）、1 筆已推進後正規化為已埋（F018）。
- 揭示狀態混合：18 hidden＋1 revealed（E025）。
- 派系：3；世界觀條目：3；設定角色卡：7。
- 帶自由文字 belief 的角色條目：4。

## 指令與實測輸出（本 repo 根目錄）

```sh
node packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js \
  check --project scripts/demo-fixtures/story/antqueen-sub-arc-trim --strict
node packages/knowledge/oh-story/skills/story-long-write/scripts/book_lint.js \
  --project scripts/demo-fixtures/story/antqueen-sub-arc-trim --strict --json
node packages/knowledge/oh-story/skills/story-long-write/scripts/settings-compile.js \
  check --book scripts/demo-fixtures/story/antqueen-sub-arc-trim
node packages/knowledge/oh-story/skills/story-proposal/scripts/review.js \
  check --review scripts/demo-fixtures/story/antqueen-sub-arc-trim/.story/reviews/faction/971533864af9e513.json
node --test scripts/tests/demo-fixture-sub-arc-trim.test.mjs
```

實測：`check --strict` exit 0 且 `{"warnings":[],"drift_warnings":[]}`；
`book_lint` 0 error、9 warning（N008×1、X003×8，清單正好等於被裁掉的第 1–8 章）；
`settings-compile check` OK；兩份 Review 帳本 `review check OK`；
測試 5 pass 0 fail（含弧內挖洞必紅的反例）。

## 測試檔

`scripts/tests/demo-fixture-sub-arc-trim.test.mjs`：大綱三層只點名 9–13、正文 byte-identity、
每份 JSON 對 own 它的 schema 驗證、熵計數、lint 的斷號清單等於弧外，
並在暫存副本裡把弧中間一章挖掉證明斷號會紅。計數斷言共用
`scripts/tests/helpers/sub-book.mjs`，五個 sub-* fixture 共用同一組底册斷言。
