# Agent Note: demo fixture 收斂，一個子特性一具 fixture

Status: implemented

## Problem

`scripts/demo-fixtures/story/` 有兩代 antqueen fixture：舊的 `antqueen-*` 群是先建的切片，
`antqueen-sub-*` 群（見 2026-12-20-subfeature-fixture-entropy）是之後在旁边新建的小型完整書。
同一子特性被測兩次（checkpoint、world 設定層、simulation 目錄），而且舊群各檔只被自己的
`demo-fixture-*.test.mjs` 或行為測試引用，形成平行家族。

## Decision

一個子特性只留一具 fixture，原則上保留 `antqueen-sub-*`（小型完整高熵書），把舊測試独有的
場景或斷言搬過去，再刪舊檔與舊測試。逐項先核對雙邊測試，不是同一子特性的配對就兩邊都留並說明。
本案各步（一步一個 commit）：

1. `antqueen-checkpoint` → `antqueen-sub-checkpoint-load`：`helpers/book-fixtures.mjs` 的
   `BASE_BOOK` 改指 sub 書；`book-fixtures.test.mjs` 裡的 checkpoint/legacy/tampered/
   missing-entry/untrusted-extra 情境群整組搬進 `demo-fixture-sub-checkpoint-load.test.mjs`，
   計數改按第 13 章底账（7 角色、14 伏筆、19 事件）；主帳 key 以條目的 slug 為準
   （伏筆與事件的 slug 是 F0xx/E0xx，x-tag 只是檔名與 manifest id）。刪除 `antqueen-checkpoint`。
2. `antqueen-world` → `antqueen-sub-module-world`：兩本測的是同一子特性（world／faction
   設定檔與由其 x-tag 配發的 Review 帳本連結）。把舊測試独有的斷言——帳本 id 由
   `mintXTag("reviews.id", "<kind>:" + 文件 x-tag)` 配發、帳本 `subject` 是 Ref 不是檔名、
   派系 norms 以 `norm-001..003` 檔內穩定 id 依序排列——搬進
   `demo-fixture-sub-module-world.test.mjs`。刪除 `antqueen-world` 與其測試。
3. `antqueen-simulation` → `antqueen-sub-module-simulation`：兩本都是 story-sim 目錄
   （traits/skills/events）加讀它的人物狀態；sub 書以 `oh-story/module/simulation/v1`
   片段與 repo 自己的工具（`check-state`／`effective`／`reconcile`）斷言，嚴格更強。
   `story-sim-trigger-records.test.mjs` 的 plan apply 觸發記錄場景（只為附 point 的格子寫
   記錄、冪等、無 point 格子只落效果、非法 `--point` 被擋）整組搬進
   `demo-fixture-sub-module-simulation.test.mjs`，點位事件改用本 fixture 的 `form-audit`
   （resolved 斷言改按 skill:anchor 落 dynamic_traits），無 point 的第二事件仍在暫存副本
   注入；另把舊測試独有的「事件選項 effects 由 rules 模組的 Effects 定形」斷言搬過去。
   刪除 `antqueen-simulation`、`demo-fixture-simulation.test.mjs` 與
   `story-sim-trigger-records.test.mjs`。
4. `antqueen-faction-effects` → `antqueen-living-state`（不是映射寫的 sub-module-social）：
   核對後 `sub-module-social` 只有設定層關係邊與派系規範，沒有 `tracking-faction` 條目；
   真正同子特性的是舊群內這兩本——派系／世界觀活狀態與效果交接。兩本的派系 influence 20
   與世界觀 institutions 起點逐字相同，`antqueen-living-state` 是嚴格超集，故把
   `.story/story-sim` 事件疊加層逐字搬進超集，`story-sim-faction-effects.test.mjs` 的
   效果交接場景（dry-run 只交 patch 不落盤、正式套用後條目檔與 manifest 摘要不變、
   世界觀只列被碰欄位、未知派系欄位報未知效果）整組併入
   `demo-fixture-living-state.test.mjs`，成為該書唯一測試家族。刪除
   `antqueen-faction-effects` 與 `story-sim-faction-effects.test.mjs`。
5. `antqueen-narrative` → `antqueen-storyboard`（不是映射寫的 sub-arc-trim）：
   `antqueen-sub-arc-trim` 刻意只留兩檔大綱（sequence 與 chapter-cuts），沒有卷綱層；
   舊群中唯一帶真實卷綱段落轉寫的是 `antqueen-narrative/outline/volume-01.json`。
   把該文件逐字搬進 `antqueen-storyboard`（本就不是正文刪節的合成書），只新增
   `sequence_ids` 段落指向其 `seq-001`，一具卷綱同時支撐「真實卷綱段落」與
   「四層分鏡印章」兩組斷言；「結構化真實卷綱段落、不殘留 invented notes」的斷言
   搬進 `demo-fixture-storyboard.test.mjs`。刪除 `antqueen-narrative` 與
   `demo-fixture-story.test.mjs` 裡的卷綱 describe。
6. `antqueen-modules` 刪除（映射寫往 sub-module-character）：核對後它的帳本計數與
   `蟻后的前夜` 完全相同（6 角色、12 伏筆、16 事件），是 sub 底册出現前的「各模組都在
   的最小書」舊版。它的四條斷言（必要路徑存在、150 KB 裁切預算、逐檔可解析、README
   出處）都是該檔自己的裁切守門，不遷移到別檔；「各模組都在」的角色由 `antqueen-sub-*`
   群以更強的斷言完全承擔（`sub-book.mjs` 逐檔驗證 schema 與精確計數，各 module fixture
   綁各自的模組片段）。故連同 `demo-fixture-modules.test.mjs` 刪除，不保留舊計數。
7. 一檔一族的收尾：`sim-core.test.mjs` 不再讀 `antqueen-beat-triggers` 的日誌檔，凍結
   日誌逐字內聯為單測輸入（該檔的契約仍由 `demo-fixture-beat-triggers.test.mjs` 守）；
   `snapshot-subjects.test.mjs` 不再複製 `antqueen-tracking-replay` 的個人狀態，改內聯
   最小 `Character.State` 替身（狀態契約由 `demo-fixture-sub-module-character.test.mjs`
   與 `demo-fixture-tracking-replay.test.mjs` 各自守）；`book-fixtures.test.mjs` 的
   registry 複製測試改以共用來源書 `蟻后的前夜` 為對象。
   registry 清單錨點也不再點名 `antqueen-trimmed`（該檔只屬
   `demo-fixture-story.test.mjs` 一個家族），改用 `蟻后的前夜` 與另一本書。

既有缺口（不在本案範圍，未憑空補寫出處）：`antqueen-chronicle`、`antqueen-proposal`、
`antqueen-storyboard`、`antqueen-tracking-replay`、`antqueen-trimmed`、
`trick-narrative-demo` 從始就未登記在 `sources.json`；本案只移除已刪除檔的條目。

8. 核對後「不是同一子特性」、兩邊都留的舊檔（各給理由）：
   - `antqueen-beat-triggers`（映射寫往 sub-arc-trim）：sub 底册的大綱沒有 trigger 欄位、
     也沒有任何 `ch-0NN.triggers.json` 凍結日誌，正文無 span 標記；beat／trigger 回放
     （`beatFrames`／`preflightBeatSheet`／`sequenceFrame`）在 sub 群無對應資料可斷言。
   - `antqueen-storyboard`（映射寫往 sub-arc-trim）：sub 底册刻意不含分鏡層；四層
     Volume→Sequence→Storyboard→ChapterCut 的印章一致與過期切點反例只能在此斷言。
   - `antqueen-tracking-replay`（映射寫往 sub-checkpoint-load）：checkpoint 載入與
     DeltaLog 重放是兩個子特性；`tracking/changes.json` 的逐章重放、remove 點名與
     基準不改只在這裡可測。
   - `antqueen-living-state`／`antqueen-trimmed`：前者是派系活狀態的正主（見 4）；後者
     只留真正独有的兩個場景——角色卡與其附拒絕記錄的 Review 帳本連結（sub 群沒有
     character 帳本），以及帶 `applied_effects` 的歷史條目加內嵌帳本的 Snapshot 投影。
     其世界觀連結與 `Character.State` 場景與 sub-module-world／sub-module-character 重複，
     已從測試移除。
   - `antqueen-proposal`（映射寫往 sub-module-review）：review fixture 依既定設計
     「不新增檔案層」，整個 repo 只有這裡帶 `.story/proposals` 與 `.story/candidates`
     的盤上實例；proposal 容器契約不可搬到別檔。
   - `antqueen-chronicle`（映射寫往 sub-knowledge-demo）：knowledge report 讀帳本與
     concept→chronicle 編譯／日期窗投影是兩個子特性；只有這裡帶 `settings/world/concept/`
     與可重複生成的編年史產物。

## Alternatives considered

- 保留 `antqueen-checkpoint` 當基底、sub 書另測：被否決，兩本是同一子特性的新舊兩版，
  sub 書是舊切片的嚴格超集，舊切片的情境斷言全部可在 sub 書上重現。
- 把舊情境群留在 `book-fixtures.test.mjs`：被否決，那些斷言是該書的契約，應歸該書的測試家族；
  `book-fixtures.test.mjs` 只留 helper 機制（暫存目錄清理、adoptable book、registry）。

## Consequences

- 主帳 key 與 manifest id 的差別（slug 對 x-tag）由搬過來的斷言明確寫出；舊測試用
  `entry.id` 當主帳 key 的寫法在伏筆／事件層是錯的，一併修正。

## Verification

最終狀態（fixture-consolidation 分支，7 個 commit，每步子特性一個）：

- `pnpm test:scripts`：1466 pass、0 fail、0 skipped（基線 7ea591fe 為 1475 pass；淨差為
  刪除的重复測試與合併後的測試數）。
- `pnpm test:ael`：0 errors、0 warnings，coverage 350/350。
- `node scripts/sync-shared-assets.mjs --check`、`pnpm audit:naming`、`pnpm docs:api:check`：皆通過。
- 每個保留的 fixture 只被一個測試家族引用（`蟻后的前夜` 為共用來源，由各 sub 測試做
  逐字對照；`helpers/book-fixtures.mjs` 的情境套件以 `antqueen-sub-checkpoint-load`
  為基底，屬該檔測試家族的一部分）。
