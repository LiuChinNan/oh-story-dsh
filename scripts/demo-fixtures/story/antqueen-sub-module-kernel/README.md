# antqueen-sub-module-kernel：kernel 模組（身分、時間、參照）的小型完整書

來源書：本 repo 的遷移副本 `scripts/demo-fixtures/story/蟻后的前夜/`。本 fixture 的底册
與 `../antqueen-sub-arc-trim/` 相同（正文第 009–013 章、大綱兩檔只留這五章、設定與
Review 帳本、第 13 章底账，加同一組熵資料），子特性是 **kernel 模組的 primitives**：
x-tag 身分、slug、邏輯參照 `<kind>:<id>`、故事日期與章節刻度。所有斷言都綁在
`oh-story/core/v1` 的 kernel 片段上；kernel 沒有的定義（例如 `Character.Profile`）
一律往 `oh-story/module/character/v1` 找，測試把這條規則本身也當成斷言。

## 一、從來源書裁入（trimmed）

- 底册全部：第009–013 章正文逐字、大綱兩檔只留第 9–13 章、設定卡與 Review 帳本、
  第 13 章底账（逐章記錄與字數帳是第 1–13 章的最小健全超集）。同
  `../antqueen-sub-arc-trim/README.md` 第一節。
- **本 fixture 多做的一件事**：把設定層裡 10 處指向第 1–8 章與書外詞條的內嵌
  `<x-tag id="…" …>` 標記退回純顯示文字（只保留標記內的文字，文字本身逐字不動）。
  理由：一本要能獨立通過檢查器的書，不能帶著解析不到的內嵌身分；被退回的 10 處是
  `settings/factions/江戸氏一族.json` 6 處、`settings/world/總綱.json` 4 處，
  全部指向被裁掉的範圍之外。書本其餘層沒有刪任何內容。

## 二、由 repo 工具產出（derived）

- 三份世界觀條目的全部 8 條 `laws[].id`：改用 repo 自己的配發規則重鑄
  （`story-proposal/scripts/proposal-accept.js` 的 `ensureWorldEntryIds`：
  `mintXTag("world.laws.id", "<doc.id>:law-<n>")`）。來源書與底册 fixture 在這裡
  是手寫 hex（`8a5ad1ad…`、`8f1a2c3d…` 這種連號），本 fixture 一律換成配發值；
  `settings/world/總綱.json` 原本就是配發值，重鑄後不變。
- 設定卡與帳本條目的 id：沿用工具配發規則核對（角色以 `identity.name` 為種子、
  派系與世界觀以檔名 slug 為種子、事件與伏筆以 `timeline.id`／`promises.id` 加
  slug 為種子），測試逐條重算並要求相等。
- 其餘派生層同底册：`sync-views --apply` 的條目 JSON（`tracking/characters/`、
  `foreshadow/`、`timeline/`）、`settings-compile.js compile`
  的 chronicle。

## 三、為熵新增（added）

- 底册熵集同 `../antqueen-sub-arc-trim/README.md` 第三節（霧崎千夏、放送部、
  都市伝説、E023/E024/E025、F018/F019）。
- 兩條「以 x-tag 指名對方」的欄位（kernel 的跨檔參照語法，書中原本沒有）：
  `settings/characters/kirisaki-minatsu.json` 的 `psyche.dynamic_traits` 加
  `{"kind":"faction-role","target_id":"ea4a85da1a6f122e","role":"member"}`（放送部）
  與 `{"kind":"student","target_slug":"prefectural-high-school","stage":"high-school","year":3}`，
  `psyche.static_traits` 一筆、`psyche.wishes` 一筆（都照 character 片段的欄位契約）。
  `settings/factions/broadcast-club.json` 的 `norms[0].enforced_by = 0a014b295abb0a05`
  （學生會的 x-tag）。
- 兩處**解析得到**的內嵌身分標記，放在 `settings/world/都市伝説.json` 的 notes：
  `53ab415e5c0317e3`（新增事件 E025）與 `111526bb4fc393fa`（霧崎千夏）。

## 身分紀律（測試斷言的計數）

- x-tag 全集 56 個；設定文件 13 份（角色 7、派系 3、世界觀 3）；帳本條目 40 筆
  （角色 7、事件 19、伏筆 14）；世界法律列 8 條，id 全部是配發值。
- 邏輯參照 44 條：`character:` 39、`review:` 2、`faction:` 1、`world:` 1、
  `plot-event:` 1；以 x-tag 指名對方的欄位 2 條，全部解析得到。
- 內嵌 `<x-tag>` 標記 2 處，全部落在本書的 x-tag 全集內。
- 無名實體的慣例照來源書：沒有可名之源時，顯示名就是自己的 x-tag
  （`117e77c79cfce958` 同學、`江戸氏一族.json` 的 `identity.name`）。

## 指令與實測輸出（本 repo 根目錄）

```sh
node packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js \
  check --project scripts/demo-fixtures/story/antqueen-sub-module-kernel --strict
node packages/knowledge/oh-story/skills/story-long-write/scripts/book_lint.js \
  --project scripts/demo-fixtures/story/antqueen-sub-module-kernel --strict --json
node packages/knowledge/oh-story/skills/story-long-write/scripts/settings-compile.js \
  check --book scripts/demo-fixtures/story/antqueen-sub-module-kernel
node packages/knowledge/oh-story/skills/story-proposal/scripts/review.js \
  check --review scripts/demo-fixtures/story/antqueen-sub-module-kernel/.story/reviews/faction/971533864af9e513.json
node --test scripts/tests/demo-fixture-sub-module-kernel.test.mjs
```

實測：`check --strict` exit 0，逐字
`{"last_committed_chapter":13,"state_revision":27,"warnings":[],"drift_warnings":[]}`；
`book_lint` 0 error、9 warning（N008×1、X003×8，就是被裁掉的第 1–8 章）；
`settings-compile check OK (0 concepts, 0 entries)`；兩份 Review 帳本 `review check OK (0 entries)`；
測試 9 pass 0 fail。反例：把 `enforced_by` 改成本書沒有的 x-tag → 未被解析的參照 1 條；
在 notes 加一個格式合法但不存在的 `<x-tag>` → 解析器點名它；
`2029-13`、`2029-0`、`29-05` 不通過 `StoryDate`；`Slug` 拒絕中文顯示名。

## 測試檔

`scripts/tests/demo-fixture-sub-module-kernel.test.mjs`：底册健全性、13 份設定文件與
40 筆條目 id 的配發規則、8 條法律列改用工具規則重鑄、內嵌身分只解析到書內、
44 條邏輯參照的語法與解析、時間與 slug 的正反例、片段歸屬（kernel 沒有
`Character.Profile`），以及身分表面的計數。共用底册斷言在
`scripts/tests/helpers/sub-book.mjs`。

## 四、本輪重寫（2026-12-21，作者撰寫）

第 009–013 章不再是底册的章節，而是本具自己的五章連作：設定世界 → faction →
character → R-18 大綱（`outline/sequence-001.json`＋`outline/chapter-cuts.json`）→
正文 → tracking，六步照序做。R-18 一律白描（脫衣、摸乳、吃乳、插入、射精分章落地，
同意要一句問一句答，動作者全滿十八歲）。派生層一律由工具產生：
`tracking_commit.js sync-views --apply` 後原樣copy回本目錄，
`check --strict` 零警告零漂移。

### 故事線：停電的夜晚，最小必要

停電夜的宿舍。第 9 章樓長逐房點名，他在鍋爐間門框下撿到一把拴著名條的小鑰匙；
第 10 章燭下巡表、聽脈；第 11 章站前收購同型鎖的出處；第 12 章以蠟與水長量測、插入半程而停；
第 13 章洗髮椅吃乳、以她的手讓他射精，鑰匙轉開寄物箱，『最小必要』清單第三頁見光。
本具最深的一層是 kernel 的引用與標記紀律：全書 44 條邏輯參照、56 個 x-tag 身分、
兩處內嵌標記都由工具解析，正文與大綱不新增可解析字串，計數不動。
