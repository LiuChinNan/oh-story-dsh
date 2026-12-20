# antqueen-modules — 模块单元测试用的截取示例书

來源：`/Users/cnliu/project_cn/github.work.novel.antqueen_2029/蟻后的前夜`
上游 commit：無（直接從來源書的工作副本建立，不綁 commit）

本 fixture 的目的只有一個：用最少的檔案讓每個模块都有一份可讀的真實資料
（書設定、角色／派閥／世界設定、卷綱、細綱正本、分場、追蹤主帳與角色條目、
個人狀態、伏筆、時間線、兩章正文）。書內產物除章節正文外一律 JSON，
本 fixture 不设 `sections.legacy` 這類向後相容桶。

## 建法（照序）

1. 先把來源書整棵（解 symlink）複製到 repo 外的暫存目錄，來源書本身唯讀、未寫入。
2. 用 repo 自己的工具遷移，不手寫 JSON：
   - `migrate-layout.js --project <copy> --spec-language en --apply`（結構名與設定檔名轉英文）
   - `outline_migrate.js migrate --book <copy> --apply`（產生 `volume-outline`／`book-outline` 文件）
   - `tracking_commit.js sync-views --project <copy> --apply`（把 `追踪.old/_tracking-state.json`
     升到 schema_version 4，並生出 `tracking/characters/*.json`、`tracking/foreshadow/*.json`、
     `tracking/timeline/*.json` 條目檔與派生視圖）
3. 主帳遷移過程中，舊欄位被工具直接拒收，為讓遷移能跑完做了以下機械對應（逐項記錄）：
   - 字數記錄的 `body_sha256` 改名為 `body_md5`（本 repo 內容摘要一律 MD5；值取原摘要前 32 位元，
     不是重新計算的正文摘要，因此不可用來偵測手改）。
   - 時間線條目的 `reader_knowledge` 移到現行欄位 `reader_belief`（值逐字搬移）；
     `E001` 原檔沒有該值，取自來源 `追踪.old/时间线/读者已知.md` 的 E001 列（「讀者知道願望內容」）。
   - 角色條目與時間線條目中現行不支援的欄位（角色的 `knowledge`、時間線的 `reader_knowledge` 殘留）
     由工具要求移除，已移除。
4. 設定層（角色、派閥、世界）不放來源的舊 bundle，也不設相容桶：來源只有舊 bundle 形狀的設定
   JSON，本 repo 沒有把舊設定 bundle 轉成現行 envelope 的工具，因此設定一律逐字取既有 fixture
   的現行契約文件，出處逐檔見下方「借自既有 fixture」。
5. 卷綱 `outline/volume-01.json`：`outline_migrate.js` 寫出的文件（123,874 B）只留前 10 行開頭記錄，
   並在文末標明是截取；其餘卷綱、`outline.json`（92,099 B）不帶。

## 借自既有 fixture 的檔案（來源沒有現行契約形态的設定與分場／個人狀態 JSON）

設定層全部借既有 fixture 的現行契約文件。理由是一件事：來源書 `蟻后的前夜/settings/` 只有
舊 bundle 形狀的 JSON（`$meta`／`$list`／`x-tag` 標記），本 repo 沒有把舊設定 bundle 轉成現行
envelope 的工具，而本 fixture 不设相容桶。以下皆為逐字複製，id 與檔內參照未改一個欄位。

以下逐檔列出去處（皆為逐字複製，id 與檔內參照未改一個欄位）：

- `settings/characters/asakura-yuma.json` ←
  `antqueen-intimacy` 的 `settings/characters/淺倉悠真.json`（該 fixture 已於 2026-12-20 收斂時刪除；
  id `d14a0345d6a41c15`，與本 fixture 的 `tracking/personal/d14a0345d6a41c15.json` 同一名角色）。
- `settings/characters/aya.json` ←
  `scripts/demo-fixtures/story/成年向示範/settings/characters/aya.json`（id `4e9947d99ad47376`）。
- `settings/characters/mayo.json` ←
  `scripts/demo-fixtures/story/成年向示範/settings/characters/mayo.json`（id `099acc8cb0acc1e5`）。
- `settings/factions/edo-clan.json` ←
  `scripts/demo-fixtures/story/antqueen-world/settings/factions/江戸氏一族.json`；內容沿用，`id` 改成 `mintXTag("factions.id", "edo-clan")` 的 x-tag（原檔的 `id` 是中文顯示名，違反 entity id 不變量）。2026-12-20 起重複刻上游重建後的輸出：`identity.name` 是文件的 x-tag（`structureFaction` 取 `document.id`），並带自己的 `sections.review_id`。
- `settings/world/總綱.json` ←
  `scripts/demo-fixtures/story/antqueen-world/settings/world/總綱.json`（`id` 為 x-tag `1236187cd569d7d7`；2026-12-20 起重複刻，含指向 x-tag 帳本的 `review_id`）。
- `tracking/personal/d14a0345d6a41c15.json` ←
  `scripts/demo-fixtures/story/antqueen-living-state/tracking/personal/d14a0345d6a41c15.json`
  （以角色 x-tag `d14a0345d6a41c15` 為檔名）。
- `outline/sequence-021.json` ←
  `scripts/demo-fixtures/story/antqueen-storyboard/outline/sequence-001.json`（改寫後 `id` 為 `seq-021`）。

對借來的檔案動過的唯二之處：

- `tracking/personal/d14a0345d6a41c15.json`：只把 `through_chapter` 從 7 改為 22
  （對應本 fixture 的正文章號）。该角色的 x-tag 與 slug（`d14a0345d6a41c15`／`asakura-yuma`）
  與來源書主角一致，未另鑄 id；角色卡 `asakura-yuma.json` 的 id 就是同一個，兩者互相對得上。
  2026-12-20 起重述：移除 `secrets` 欄位（現行 `$defs.Character.State` 沒有這個欄，知情歸
  `tracking-knowledge`／`tracking-secret` 層），其餘欄位未動。
- `outline/sequence-021.json`：`id` 改成 `seq-021`、`seq-scene-001` 改成 `seq-scene-021`、章號 8 改成 21。
  內容（場景摘要、地點 slug）沿用該 fixture，不是來源書資料。

檔名規則：三份角色卡的檔名照卡內 `identity.slug`（`asakura-yuma`／`aya`／`mayo`）。
派閥三份：`edo-clan.json` 的內容借自來源 fixture，但 `id` 改成 x-tag、檔名改成可讀 slug；`student-council.json` 與 `kendo-club.json` 是新寫的現行契約文件，
檔名照文件內 slug，`id` 以 `mintXTag("factions.id", slug)` 配發並用 faction schema 驗證通過。
世界一份 `總綱.json` 同樣照來源 fixture 的檔名。

要留意的參照關係：

- `settings/factions/edo-clan.json` 的 x-tag 參照指向江戸冴子（`9ae78adb3a2e5f91`）與江戸氏
  （`6bebb5e7d27bc52a`）。江戸冴子在本 fixture 只有 `tracking/characters/` 的條目檔與視圖，
  沒有設定卡（她的設定卡在來源書是舊 bundle）。
- 兩份設定各自接本 fixture 內的 Review 帳本（由 `review-ledger.js` 現場鑄造）：
  `.story/reviews/world/c04e7553fa9deee7.json`（subject `world:1236187cd569d7d7`）與
  `.story/reviews/faction/21cdb1c799444115.json`（subject `faction:46c5b0830f00657a`）。
  舊版指向 `antqueen-world` 以 slug 鑄的 `31f44a2e0f58bff2` 的悬空 `review_id` 已刪除，不留別名。
- 借來的綾／真昼兩卡屬於另一本書（`成年向示範`），與《蟻后的前夜》的劇情不相干，
  只在格式層当範例；它們與本 fixture 的 tracking 名冊沒有對應關係。

## 保留（來自來源書的部分）

- `.story/config.json`：逐字複製來源，只把 `spec_language`、`spec_file_names` 由 `zh-TW` 改為 `en`
  （因為本 fixture 的樹與檔名採英文形態；未改 `layout`）。2026-12-20 起補上現行
  `book-config` 契約要求的 `kind: "book-config"`（常數欄位，非鑄造 id）。
- `outline/`：`volume-01.json`（截取）；`sequence-021.json` 是第 21 章的細綱正本，出處見上方「借自既有 fixture」。
- `chapters/`：第021、022 章正文，逐字複製，未去味、未改字。
- `tracking/_tracking-state.json`：遷移後的主帳（含全部 6 位核心角色名冊、17 條伏筆、
  16 條時間線事件、13 筆字數記錄與 manifest），未再裁剪帳本內容。
- `tracking/characters/`：主帳名冊全部 6 位的 `.json` 條目檔與 `.md` 視圖（條目檔與主帳的
  manifest 必須一致，缺檔會被讀取端報錯，所以全留）。
- `tracking/foreshadow/`、`tracking/timeline/`：manifest 登記的全部條目檔，加
  `context.md`、`foreshadow.md`、`timeline/author-truth.md`、`timeline/reader-known.md` 四個派生視圖。

## 裁掉

- `正文.old/`（13 章舊正文）：已被 `chapters/` 的第 021–026 章取代，且那些章沒有對應的細綱正本。
- `追踪.old/_旧追踪存档/`：同一帳本的更舊存檔，重複。
- `tracking/records/` 沒有裁：主帳的第 1–13 章字數記錄需要對應 delta，否則 strict 檢查會失敗。
  13 個記錄只有 8.6 KB，代價是 13 筆「逐章記錄沒有對應正文」的 X003 warning（見下）。
- `.story/work/`（約 700 KB 草稿與 revision-backup）、`.story/proposals/`：非契約檔。
- `outline/.old/`、`outline/卷綱_第02–11卷`、`outline.json`、`章綱_第01卷.json`（空物件 `{}`）：
  超出「一卷一正本一分場」的最小集。
- 來源書 `settings/`、`outline/` 的全部檔案（含舊 bundle 的 `.json` 與其 `.md` 雙生檔）：
  來源設定是舊 bundle 形狀，不進本 fixture；設定層改用既有 fixture 的現行契約文件。
  需要留意的是，這使 `tracking/characters/` 裡的角色（江戸冴子、白山実咲、筑波班導、男死黨、
  赤城玲奈）在設定層沒有對應的卡，只有追蹤層條目。
- 第 023–026 章正文：只要求兩章。

## R-18 檢查

來源卡規明文「全員成年」，來源全部角色卡都含此條；主角 18 歲，男死黨「同屆十八歲」，
筑波班導為教師。第 021、022 章親密場景的登場者是江戸冴子（成年）、淺倉悠真（18 歲）、
白山実咲（成年，旁觀）。兩章全文與保留的設定檔以 `1[0-7]歲`、`未成年`、`國中生`、`小學生`
檢索均無命中，因此沒有因年齡而需要排除的檔案或場景。
`settings/characters/asakura-yuma.json` 的 `identity.age` 為 18，與個人狀態檔的 `age` 一致；
借來的綾 26 歲、真昼 29 歲，皆為成年角色。

## 大小

74 個檔案，約 97,400 bytes（約 95 KiB，含本 README），在 150 KiB 上限內（既有測試的門檻是 150 KiB）。
最大三項：第022 章正文 14,083 B、本 README 12,371 B、第021 章正文 11,976 B。
本檔自計精確位元數會自我震盪，因此這裡只記量級；實測請跑下方指令。

## 已知的 lint 結果（不視為本 fixture 的缺陷）

驗證指令：

```
node packages/knowledge/oh-story/shared/scripts/book_lint.js --project scripts/demo-fixtures/story/antqueen-modules --json
node packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js check --project scripts/demo-fixtures/story/antqueen-modules
node --test scripts/tests/demo-fixture-modules.test.mjs
```

大小實測（含本 README）：

```
find scripts/demo-fixtures/story/antqueen-modules -type f -exec stat -f '%z %N' {} + | awk '{s+=$1} END {print s}'
```

- `book_lint`：2026-12-20 起，`shared` 版 `book-lint-rules-j.js:99` 引用未定義的 `SPEC_LANGUAGES`
  （main 上既有缺陷，自 `8d9200a6` 抽出 J 規則群時即在；两份副本同樣），凡帶 `spec_language` 的
  `.story/config.json` 都會讓 book_lint 拋 ReferenceError，因此本 fixture 的「0 error」結論暂时無法重驗，
  留待工具修復。`J007` 的根因是 shared 版的 `tracking_commit.js` 缺少三個同層依賴
  （`wordcount_core.js`、`trigger_log.js`、`sim-core.js`）；它們已登記進 `shared/manifest.json` 並同步到各 consumer，
  `tracking_commit.js check --project … --strict` 在 2026-12-20 重跑 `sync-views --apply` 後 exit 0 且無 drift。
- 2026-12-20 重建（fixture-rebuild 分支）：世界與勢力設定重刻自重建後的 `antqueen-world`，
  兩份帳本由 `review-ledger.js` 鑄出；`tracking/personal` 移除 `secrets`；
  派生視圖與角色條目檔全部改由 `tracking_commit.js sync-views --apply` 重新生成
  （13 檔：6 個角色 `.json` 條目更新、6 個 `.md` 視圖新增、`context.md` 更新）。
- `N008`（warning）：章號斷號（1–20 缺）。這是刻意只留兩章正文的結果。
- `X003`（13 筆 warning）：第 1–13 章有逐章記錄但沒有對應正文，因為正文只留第 21–22 章。
  要消掉它就得帶回 13 章正文，會超過 150 KB；這裡選擇保留主帳需要的 delta。
- `--project` 而非 `--book` 才是這個 CLI 的參數名。

## 未做的事

- 未執行任何 git 指令、未 commit。
- 未修改來源書、未修改本 repo 其他檔案（只新增本目錄）。
- 未跑 `pnpm`/build/test；本目錄不是 schema 的輸入，`scripts/schema-modules.json` 不涉及。
