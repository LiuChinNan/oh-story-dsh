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

- `chapters/`：第009–013 章不再是底册正文。本副本依長篇流程（設定世界→faction→
  character→R-18 大綱→正文→tracking）重寫自己的五章「訂票線」：舊私鐵停駛前，
  舊票窗出現一張機器已不印的舊式訂席票，收票欄已填名。五章各 reinterpret 同一組
  場景框架——舊票窗關帳逐張點訂席票（深夜的點名簿）、夜間班車第三排的裂縫座位
  （第三排）、還出得出舊式紙的站前便利商店補機、末班表八秒差的逐站核對（量測）、
  終點候車室那張隨理髮店結業流出的舊洗髮椅（洗髮椅）。測試不再做與底册的
  byte-identity（overlay 家族容許每具擁有自己的正文），改由
  `storyctl.js chapter check` 的正文字數與品質閘把關。
- `outline/sequence-001.json`：十個 beat＝五母（埋／升／翻／換手／收，
  `beat-09..beat-13`）加五子（門檻，`parent_id` 掛母）；scene、timeline 列只點名
  第 9–13 章；`id`、`plot_event_ref`、`chapter_budget`、`word_budget` 逐字沿用，
  `parts` 改寫成描述本弧的一條。另新增每章細綱五份。
- `outline/chapter-cuts.json`：只留 `cut-009..cut-013` 五行，欄位逐字沿用。
- `settings/characters/`、`settings/factions/`、`settings/world/總綱.json`、
  `settings/world/校園場域.json`、`.story/reviews/`：取自來源書同路徑檔；
  其中霧崎卡、放送部卡、都市伝説卡为本具故事重寫（舊票窗打工、末班報導、
  末班日與訂席票的傳說）。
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

- `tracking/characters/`、`tracking/foreshadow/`、`tracking/timeline/` 下的條目 JSON：
  `tracking_commit.js sync-views --apply` 重繪；零漂移由 `check --strict` 驗證。
  舊的 `.md` 視圖（`context.md`、`foreshadow.md`、`timeline/author-truth.md`、
  `timeline/reader-known.md`、`characters/*.md`）已退役，提交器遇到就刪，本具不含這些檔案；
  人要讀狀態跑 `tracking_query.js context`。
- `settings/world/chronicle/YEAR_MON_DATE.json`：`settings-compile.js compile` 產出。
- `tracking/foreshadow/3b1d8d1eaf5cbfc7.json`（F018）的 `status` 欄：寫入時是
  `advanced`＋`ledger_status:"已埋"`，`sync-views` 按「讀取端優先採信 ledger_status」
  把 status 正規化為 `planted`。這是工具的決定，不是本檔的手改。
- 新增條目與新增設定卡的全部 id：`mintXTag` 配發（見下），沒有手寫 hex。

## 三、為熵新增（added，不宣稱是裁入）

一條連貫的多章弧（訂票線），加一個新角色、一個新派系、一個新世界觀條目：

- 角色 霧崎千夏：`characters.id = mintXTag("characters.id","霧崎千夏") = 111526bb4fc393fa`；
  `settings/characters/kirisaki-minatsu.json`＋`tracking/characters/111526bb4fc393fa.json`，
  並加入主帳 `active_character_names`。本副本的她放學後在舊票窗打工，是訂票線的驅動者。
- 派系 放送部：`settings/factions/broadcast-club.json`（id `ea4a85da1a6f122e`）。
- 世界觀 都市伝説：`settings/world/都市伝説.json`（id `69fd286e592ef135`）。
- 事件三筆，分佈在第 9、11、13 章：
  `E023`（舊式訂席票已被人自己填名，hidden）、`E024`（票紙出自站前補機、字與
  放送部原稿同源——做票的是霧崎，hidden）、`E025`（收票欄是她替母親填的，
  第三排靠窗留給沒到過終點的母親，**revealed**，揭示章 13）。id 皆 `mintXTag("timeline.id", slug)`。
- 伏筆兩筆：`F018`（已埋：那張票為什麼要有人自己做）、`F019`（**paid／已回收**：
  第三排靠窗留給誰）。id 皆 `mintXTag("promises.id", slug)`。
- 主帳 `context.continuity_risks` 與 `next_chapter_commitments` 各加一條，與該弧一致。
- 五章各一筆 `Intimacy.Record`（同意問答、警告、高潮計數、事後照護、敘事功能、
  方向），以 mode=revision 交易逐章提交；R-18 白描：脫衣（第9章天橋下褪到胸衣）、
  摸乳吃乳（第10章班車第三排）、手交到射精（第11章筆盒下）、門口插入停在發車廣播
  （第12章終點月台，她先停、她又動）、收束（第13章洗髮椅頭枕上的兩只手）。
  正文與大綱由 `storyctl.js chapter check`／`chapter accept-current-length --force`
  提交（本五章 399–471 字，低於細綱目標 2400，屬作者選定的精簡長度，工具以
  accepted_current_length 记账，不手改 md5）。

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
