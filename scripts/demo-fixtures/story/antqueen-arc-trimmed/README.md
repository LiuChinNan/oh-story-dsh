# antqueen-arc-trimmed：第 024–026 章那一線的截取示例書（模組單元測試用）

來源書：`/Users/cnliu/project_cn/github.work.novel.antqueen_2029/蟻后的前夜`（`settings/`、`outline/` 是指向 `../wiki-root/raw/蟻后的前夜/` 的 symlink，本 fixture 一律按解析後的實體檔案取）。
上游 commit：無（直接從來源書的工作副本建立，不綁 commit）。

本 fixture 的目的只有一個：給模組單元測試一段**有正文、有對應大綱、有對應設定**的最小真實資料。書內產物除章節正文外一律 JSON；來源是舊 bundle 形態、本 repo 沒有轉換工具的部分，一律逐字放在 `_source/` 下，不發明結構。

## 名稱說明（先讀這一段）

派工指定的是 `scripts/demo-fixtures/story/antqueen-trimmed/`，但那個目錄**已存在**，是 2026-12-17 建立的 Snapshot 示範素材（它自己的 README 記錄的是 `snapshot.js project` 的執行契約），依派工「不要動到既有 fixture」的要求不能覆寫或擴充。本 fixture 因此落在同層的 `antqueen-arc-trimmed/`。若要改成 `antqueen-trimmed/`，只能換名或合併兩份 README 的契約，需製作人決定。

## 選定的故事線

第 024–026 章：終業式生徒會報告（報告與磨杆段）→ 脫乳貼與第二礼 → 高潮與收尾。這是來源書細綱自己切出的後三張章卡（`大綱/細綱_第021-026章_江戸冴子終業式壇上磨乳與教師席前鞠躬.md` 的 `### 第 24/25/26 章` 三節）。視點是生徒會長 江戸冴子（x-tag `9ae78adb3a2e5f91`），唯一目擊者是 淺倉悠真（x-tag `5d340a3d81c05266`）。

第 021–023 章不收：那兩段正文已在既有 fixture `scripts/demo-fixtures/story/antqueen-modules/` 裡，重複帶進來只是長檔。

## 逐檔出處

契約層（現行 on-disk contract）：

- `chapters/第024章_唸到一半吞了一口.md`、`chapters/第025章_全場沒有聲音的那半秒.md`、`chapters/第026章_坐回去遮著臉.md` ← 來源 `chapters/` 同名檔，逐字複製，未去味、未改字（`cmp` 全檔一致）。
- `.story/config.json` ← 來源 `.story/config.json`，**只加了 `kind: "book-config"`**；`schema_version`、`layout: en`、`spec_language: zh-TW`、`spec_file_names: zh-TW` 逐字沿用（讀取端三種檔名形態都認，本 fixture 唯一的契約規格檔是工具自己寫出的 `outline/volume-01.json`）。
- `outline/volume-01.json`（`kind: volume-outline`，`id: "1"`）← 由本 repo 自己的工具從「卷綱切片」寫出，不是手寫 JSON。步驟：把 `大綱/卷綱_第01卷.md` 的三段逐字切片湊成一個 `.md`，放進 repo 外的暫存書目錄，再跑 `node packages/knowledge/oh-story/skills/story-long-write/scripts/outline_migrate.js migrate --book <暫存> --apply`，取其輸出。切片取的行區間見下一節。

`_source/`（來源原檔或逐字切片，不屬契約層）：

- `_source/outline/卷綱_第01卷_切片.md` ← 來源 `大綱/卷綱_第01卷.md` 第 1–12 行（檔頭與卷一識別）、第 938–958 行（`### 2029-12-24至26（二學期終業式）` 整節，也就是本段的卷綱列）、第 1305–1313 行（`### 十二月（第 35 至 38 週）` 整節）。留這份 `.md` 是因為 `outline_migrate.js` 会把標題行丢掉（`sections.notes` 只保正文行），而這些標題正是切片的身分。
- `_source/outline/細綱_第024-026章_切片.md` ← 來源 `大綱/細綱_第021-026章_….md` 第 1–4 行（檔頭）加第 182–355 行（第 24、25、26 章三張章卡，含「这章怎么走／分场／情节安排／人物关系和出场顺序／情节细化／结尾设定和钩子」）。未含檔案末端的 `x-tag-line` 自動產生節。
- `_source/settings/characters/江戸冴子.json`、`_source/settings/characters/淺倉悠真.json` ← 來源 `設定/characters/` 同名檔，逐字（這兩位是正文以 x-tag 點名的全部角色）。
- `_source/settings/factions/江戸氏一族.json` ← 來源 `設定/factions/` 同名檔，逐字（江戸冴子所屬氏族）。
- `_source/settings/world/總綱.json` ← 來源 `設定/world/總綱.json`，逐字（卷綱自述「禁令依 總綱.md 九節」）。
- `_source/settings/world/concept/男權學園_2029_校服禁令.json`、`男權學園_2029_學生制服.json`、`男權學園_0000_風紀台帳.json` ← 來源 `設定/world/concept/` 同名檔，逐字（正文用到水手服與制服、校則檢查、風紀統計）。
- `_source/settings/術語總錄_切片_金屬乳貼_無罩條款.md` ← 來源 `設定/術語總錄.md` 第 903–911 行（`#### 金屬乳貼`）與第 1677–1685 行（`#### 無罩條款`）逐字切片。來源整檔 182 KB，超過本 fixture 的大小上限，只帶正文實際點名的兩條詞條。
- `_source/tracking/_tracking-state.json` ← 來源 `追踪.old/_tracking-state.json`，逐字（未遷移，理由見下方「未轉成 kind 的來源內容」）。

## 裁掉

- `chapters/` 的第 021–023 章：見上。
- `正文.old/`（第 1–13 章舊正文）、`追踪.old/_旧追踪存档/`：同一書的更舊正文與更舊帳本存檔。
- `.story/work/`（約 700 KB 的草稿、教授審查稿、revision-backup）與 `.story/proposals/`：非書內契約檔。
- `outline/` 的其餘檔案：`大綱.json`／`大綱.md`、`卷綱_第02–11卷`、`章綱_第01卷.json`（空物件）、`細綱_第021-026章_….json`（195 KB，且其章卡節停在第 21–23 章，比同名的 `.md` 舊）、`outline/.old/`。
- 設定其餘條目：`設定/characters/` 另七位角色、`設定/factions/` 另七個氏族、`設定/world/` 其餘檔（`年月日.json`、`病毒與改造.json`、25 個 concept 檔）、`設定/core_skill/`、`設定/索引.md`、`設定/編輯規則.md`、`設定/Wiki約定.md`、`設定/概念檔規格.md`、`設定/關係.md`、`設定/文風.md`、`設定/題材定位.md`、`設定/蟻后視角機制指南.md`。本段正文沒有點名到這些條目。

## 未轉成 kind 的來源內容（逐項，含原因）

1. 設定層全部保留舊 bundle 形態，沒有 `character`／`faction`／`world` envelope。來源的設定 JSON 是 wiki bundle：root 只有 `$meta` 與一個中文節名，節內是 `$list`、`$text` 與內嵌 `<x-tag …>` 標記。本 repo 沒有把這種 bundle 轉成現行 envelope 的工具（`artifact_migrate.js` 的 settings 步驟只吃 `settings/*/concept/` 的 `concept` 檔，實測在來源書直接報 `世界背景_2029_蟻后病毒.json schema_version 必須是 1`）。既有 fixture `antqueen-modules` 得到同一結論。要做設定卡只能借用其他 fixture 的現行契約檔，那是另一份資料，不是本段的來源，故未做。
2. 細綱章卡沒有轉成 `sequence`／`scene-plan`／`chapter-cuts`。章卡的欄位是「核心事件／字数目标／属于哪段剧情／目标情绪／这章怎么走／分场／情节细化」，要變成 `Sequence.Scene`＋`Beat`＋切點表需要判斷與補寫，屬發明結構。來源也沒有任何工具能產出這三段章節的正本。
3. 追蹤主帳不做遷移。`追踪.old/_tracking-state.json` 的 `last_committed_chapter` 是 13，名冊六位角色、12 條伏筆、16 條時間線全部屬於第 1–13 章那一線；第 021–026 章在來源沒有任何逐章記錄或條目檔（`追踪.old/逐章记录/` 只有第 001–013 章）。實測遷移路徑與阻力（在 repo 外的暫存書上跑 `tracking_commit.js sync-views`）：`timeline[].reader_knowledge` 必須改名 `reader_belief`；`wordcount_records[].body_sha256` 現行不接受；`characters[].knowledge` 現行不接受（現行要把這種知識落成 `tracking-fact` 加 belief 邊，屬發明，未做）。即便都改完，`check --strict` 仍要求 `chapter delta 1 … 13`，也就是要帶回 13 份 `tracking/records/ch-0NN.md` 與它們對應的第 1–13 章正文，與本段正文無關。因此本 fixture 只把來源主帳逐字留在 `_source/tracking/`，不寫 `tracking/_tracking-state.json`。
4. 出場器物沒有 item 條目。正文點名的器物是銀色乳貼（`銀色乳貼`／`金屬乳貼`）、立杆麥克風、水手服；來源 `設定/` 沒有 items 目錄，現行的 `Item` 只是 world module 的片段、沒有對應來源檔。只有 `術語總錄` 的兩條詞條可逐字引用，已帶。
5. 名字 x-tag 有兩套並存，本 fixture 不產生跨檔引用所以不衝突，但要留提醒：正文與設定用 `9ae78adb3a2e5f91`（江戸冴子）、`5d340a3d81c05266`（淺倉悠真）；既有 fixture 的追蹤名冊用 `25a02572d2f8f224`（江戸冴子）、`d14a0345d6a41c15`（淺倉悠真）。日後要把这一段接上 tracking 層，得先選定哪一套 id。
6. 沒有 proposal／review 帳本：來源的 `.story/proposals/` 是另一套提案格式，本段沒有對應的 `proposal`／`Review.Document`，未憑空生成。

## 大小與檔案數

實測（含本 README）：

```
find scripts/demo-fixtures/story/antqueen-arc-trimmed -type f | wc -l
find scripts/demo-fixtures/story/antqueen-arc-trimmed -type f -exec stat -f '%z' {} + | awk '{s+=$1} END {print s}'
```

17 個檔案、約 170 KB（本檔自計位元數會自我震盪，實測請跑上面的指令）。最大三項：`_source/outline/細綱_第024-026章_切片.md` 24,563 B、`_source/settings/world/總綱.json` 19,731 B、`chapters/第026章_坐回去遮著臉.md` 18,908 B。上限 40 檔／300 KB，未接近。

## 已做的驗證

```
# 對本 fixture 自己寫出的兩份契約 JSON 照 kind schema 驗證
node <repo>/scripts/… 用 packages/knowledge/oh-story/shared/scripts/json-schema.js
  .story/config.json        -> oh-story/book-config/v1     PASS（0 errors）
  outline/volume-01.json    -> oh-story/volume-outline/v1  PASS（0 errors）
# 逐字性：三份正文與七份設定檔用 cmp 對來源比對，全部一致
# 切片保真：三段切片逐行在來源檔尋得蹤跡（細綱 179 行、卷綱 45 行、術語 20 行，未命中 0）
```

未做：未跑 repo 測試套件；未跑 `book_lint`／`pnpm verify`；未執行任何 git 指令、未 commit；本目錄之外的 repo 檔案一個都沒動（因此 `scripts/demo-fixtures/sources.json` 的登记列沒加，`docs/reference/*` 也没動——登记属下一個動作，需製作人同意）。
