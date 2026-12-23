# artifact-layout：專案目錄形狀與語言契約

> 誰讀：任何會建立、讀取、改名書目錄的 skill 與腳本；story-setup 建專案、story-import 匯入、一次性遷移時必讀。
> 權威性：目錄形狀以本檔為唯一權威。其他 skill 文件的路徑例子一律視為本檔的實例；與本檔衝突時以本檔為準，不得各自另立一套。
> 可執行版本：`scripts/layout.js`（解析與建立）、`scripts/migrate-layout.js`（一次性改名）、`scripts/book_lint.js`（契約檢查，只讀）、`scripts/artifact_migrate.js`（遷移總入口：預設乾跑，`--apply` 才寫，衝突不覆蓋）。

## 一、三種名字，三條規則

先分清楚三種名字，才不會把「英文目錄」誤套到不該套的地方。

1. **結構名**：資料夾與系統檔（例如 `settings/`、`_tracking-state.json`、`config.json`）。一律英文、固定、不隨語言變。這一條沒有例外，唯一例外是「書名資料夾」本身——書名是作品名，可以是任何語言，本契約不動它。
2. **章節檔名**：正文檔（`chapters/第001章_章名.md`）。這是作者面命名，屬於內容而非結構，維持現行「第{三位補零}章_{章名}.md」不變；改它會動到既有書稿、編輯器預覽與工作台連結，不在本契約範圍。
3. **設定檔名（spec file）**：`settings/`、`outline/`、`tracking/` 底下的文件檔名。預設英文；可用 config 的 `spec_file_names` 切到 zh-CN／zh-TW 檔名。不論切到哪一種，讀取端三種都認。

## 二、工作區樹

工作區根（放書稿的資料夾）固定只有這幾層：

```text
{工作區}/
├── deconstructions/{書名}/     # 拆文庫：拆文產物，一本一個資料夾
├── .story/                      # 工作區級狀態
│   ├── config.json              # 工作區預設（可選）
│   ├── author-memory/           # 全局／題材／流程記憶（AP 編號）
│   └── work/                    # 臨時工作區
└── {書名}/                      # 一本書一個資料夾，書名可為任何語言
```

## 三、書目錄樹

```text
{書名}/
├── settings/                    # 設定層
│   ├── premise.md               # 題材定位（方向、賣點、對標登記）
│   ├── synopsis.md              # 全書梗概
│   ├── relationships.md         # 人物關係
│   ├── style.md                 # 文風（選配）
│   ├── visual-assets.md         # 視覺設定（人物／造型／地點／道具／聲線／連戲鎖；選配）
│   ├── visual-prompts.md        # 圖片提示詞（設定圖／插圖；選配）
│   ├── illustrations/            # 插圖產物：IMG-<編號>_v<N>.png 與同名 .prompt.txt（選配）
│   ├── characters/{名}.md       # 角色卡，一角色一檔
│   ├── factions/{名}.md         # 勢力，一勢力一檔
│   └── world/{主題}.md          # 世界觀，一主題一檔
├── outline/                     # 大綱層
│   ├── outline.md               # 總綱與分卷表
│   ├── volume-{NN}.md           # 卷綱，NN 兩位數
│   ├── storyboard-{NNN}.json   # 分鏡，一章一檔；分鏡為源、細綱為投影
│   └── chapter-{NNN}.md         # 細綱，NNN 三位數；區間用 chapter-{AAA}-{BBB}.md
├── chapters/                    # 正文層（章節檔名見第一節第 2 條）
├── benchmarks/{書名}/           # 對標層：從 deconstructions/ 複製來的章節、角色、劇情、設定、文風
├── tracking/                    # 追蹤層（寫作期才建）
│   ├── _tracking-state.json     # checkpoint：位置、state_revision 與帳簿；活狀態在下列條目檔
│   ├── facts/{id}.json          # 事實目錄（tracking-fact：真相與讀者揭露）
│   ├── knowledge/{id}.json      # 認知邊（tracking-knowledge：誰相信哪個事實）
│   ├── foreshadow/{id}.json     # 伏筆條目檔（tracking-promise，活狀態）
│   ├── records/ch-{NNN}.md      # 逐章記錄
│   ├── characters/{名}.json     # 角色條目檔（tracking-character，活狀態）
│   ├── personal/{x-tag}.json     # 角色個人狀態（story-sim，見 story-sim.md）
│   └── timeline/{id}.json       # 時間線條目檔（tracking-event，活狀態）
└── .story/                      # 書級狀態
    ├── config.json              # 本書設定（覆蓋工作區預設）
    ├── outline-notes/{段}.md    # 排綱筆記
    ├── author-memory/           # 書級記憶（BP 編號）
    ├── story-sim/               # 本書的 story-sim catalog 覆蓋層（traits、skills、adult terms 等）
    ├── candidates/              # 候選稿（candidate.js；AI 只寫 Suggested，定稿備份在 work/candidate-backup/）
    └── work/                    # 臨時：ch-{NNN}/、revision-backup/、deslop-backup/、outline/、import-log.md、import-source.md
```

追蹤層的分工：`_tracking-state.json` 是 checkpoint，只存位置（`last_committed_chapter`、`imported_through_chapter`）、修訂（`state_revision`）與帳簿；角色、伏筆與時間線的活狀態在 `characters/`、`foreshadow/`、`timeline/` 底下的條目 JSON（帶 `origin: "tracking-commit"` 的才是提交器寫出的那份）。讀取端一律經 `scripts/tracking_commit.js` 的 `loadState()`：它讀 checkpoint，再疊上可信條目檔，條目檔優先、主帳只在對應條目檔缺失時當 fallback。舊的 `.md` 視圖（`context.md`、`foreshadow.md`、`timeline/author-truth.md`／`timeline/reader-known.md` 及其繁簡別名）已退役，提交器遇到就刪除；要給人讀的狀態一律跑 `tracking_query.js context`，不是 `.md` 檔案。

短篇（單檔書）沒有分層目錄，三份文件平放在書名資料夾根：

```text
{書名}/
├── manuscript.md                # 正文（舊名 正文.md）
├── settings.md                  # 設定（舊名 设定.md／設定.md）
└── sections.md                  # 小節大綱（舊名 小节大纲.md／小節大綱.md）
```

## 四、目錄對照表

左欄是本契約的寫入名；右欄是只准讀、不准再寫的舊名。繁簡兩種都列，因為既有書兩種都有。

| 結構名 | 寫入（唯一） | 讀取相容（舊名） |
|---|---|---|
| 設定層 | settings/ | 設定/、设定/ |
| 大綱層 | outline/ | 大綱/、大纲/ |
| 正文層 | chapters/ | 正文/ |
| 追蹤層 | tracking/ | 追蹤/、追踪/ |
| 對標層 | benchmarks/ | 對標/、对标/ |
| 拆文庫 | deconstructions/ | 拆文庫/、拆文库/ |
| 設定／角色 | settings/characters/ | settings/角色/、設定/角色/ |
| 設定／勢力 | settings/factions/ | settings/勢力/、設定/勢力/ |
| 設定／世界觀 | settings/world/ | settings/世界觀/、設定/世界觀/ |
| 追蹤／逐章記錄 | tracking/records/ | tracking/逐章記錄/、追踪/逐章记录/ |
| 追蹤／角色狀態 | tracking/characters/ | tracking/角色狀態/、追踪/角色状态/ |
| 追蹤／時間線 | tracking/timeline/ | tracking/時間線/、追踪/时间线/ |
| 插圖產物 | illustrations/ | 插画/、插圖/ |
| 排綱筆記 | .story/outline-notes/ | .story/排綱筆記/、.story/排纲笔记/ |
| 作者記憶 | .story/author-memory/ | .story/作者記憶/、.story/作者记忆/ |
| 模擬資料 | .story/story-sim/ | .story/模擬資料/、.story/模拟数据/ |
| 章節工作目錄 | .story/work/ch-{NNN}/ | .story/work/第{NNN}章/ |
| 修訂原稿備份 | .story/work/revision-backup/ | .story/work/修訂原稿/、.story/work/修订原稿/ |
| 去味原稿備份 | .story/work/deslop-backup/ | .story/work/去味原稿/ |

## 五、設定檔對照表

`spec_file_names: en`（缺省）時的寫入名；切到 zh-CN／zh-TW 時用同列另兩欄。三欄一律可讀。

| 邏輯名 | en | zh-CN | zh-TW |
|---|---|---|---|
| premise | settings/premise.md | settings/题材定位.md | settings/題材定位.md |
| synopsis | settings/synopsis.md | settings/全书梗概.md | settings/全書梗概.md |
| relationships | settings/relationships.md | settings/关系.md | settings/關係.md |
| style | settings/style.md | settings/文风.md | settings/文風.md |
| visual-assets | settings/visual-assets.md | settings/视觉设定.md | settings/視覺設定.md |
| visual-prompts | settings/visual-prompts.md | settings/图片提示词.md | settings/圖片提示詞.md |
| outline | outline/outline.md | outline/大纲.md | outline/大綱.md |
| volume（第 N 卷） | outline/volume-{NN}.md | outline/卷纲_第{N}卷.md | outline/卷綱_第{N}卷.md |
| chapter outline（第 N 章） | outline/chapter-{NNN}.md | outline/细纲_第{NNN}章.md | outline/細綱_第{NNN}章.md |
| chapter outline（區間 A-B） | outline/chapter-{AAA}-{BBB}.md | outline/细纲_第{AAA}-{BBB}章.md | outline/細綱_第{AAA}-{BBB}章.md |
| storyboard（第 N 章） | outline/storyboard-{NNN}.json | outline/分镜_第{NNN}章.json | outline/分鏡_第{NNN}章.json |
| chapter record（第 N 章） | tracking/records/ch-{NNN}.md | tracking/records/第{NNN}章.md | tracking/records/第{NNN}章.md |
| tracking state | tracking/_tracking-state.json | 同左 | 同左 |

## 六、config

位置：書級 `{書}/.story/config.json`；工作區預設 `{工作區}/.story/config.json`。書級覆蓋工作區級，鍵缺時取缺省。

```json
{
  "schema_version": 1,
  "layout": "en",
  "spec_language": "zh-TW",
  "spec_file_names": "en"
}
```

| 鍵 | 值 | 缺省 | 作用 |
|---|---|---|---|
| schema_version | 1 | 1 | 結構版本；未來遷移用 |
| layout | "en" | "en" | 目錄形狀。目前只有 en，保留欄位給未來 |
| spec_language | "en"／"zh-CN"／"zh-TW" | "zh-CN" | 設定層、大綱層、追蹤層文件的**內容語言**；zh-TW 走繁體與台灣用語，不夾簡體 |
| spec_file_names | "en"／"zh-CN"／"zh-TW" | "en" | 設定檔**檔名**用哪一欄；不影響讀取（三欄都認） |

`spec_language` 只管設定／大綱／追蹤三層的敘述語言，不管章節正文：正文語言由作者定，skill 不代選。`spec_language` 也不改結構名，任何語言下資料夾都叫 `settings/`。

## 七、解析與寫入規則

1. **讀取**：canonical（英文）→ zh-TW 舊名 → zh-CN 舊名，取第一個存在的。三個都不存在時回傳 canonical 路徑，交給呼叫端決定要不要建。
2. **寫入**：只寫 canonical 目錄（`settings/`、`outline/`、`tracking/`）與 canonical 檔名；設定了 `spec_file_names` 就只寫該語言的檔名。**永不新建舊名**，避免同一本書長出兩套；既有舊目錄的書先跑遷移再寫新檔。
3. **同時存在**：新舊並存時新名優先，且視為待遷移衝突；遷移工具只報告，不擅自刪任何一邊。
4. **不得猜**：解析不到就回報缺哪一個路徑，不用「差不多」的名字硬湊。

## 八、遷移

```text
node {skill 根}/scripts/migrate-layout.js --project {書目錄}            # 乾跑，只印計畫
node {skill 根}/scripts/migrate-layout.js --project {書目錄} --apply    # 實際改名
```

- 只做改名，不改檔案內容；正文一字不動。
- 目標已存在、或新舊並存時，該項跳過並列入 conflicts，退出碼 1。
- 大綱 Markdown 轉 JSON：`node {skill 根}/scripts/outline_migrate.js migrate --book {書目錄} [--apply] [--force]`；`.md` 不改不刪。
未對應的內容：大綱收進 `sections.notes`；追蹤視圖只在該 kind 的 schema 有 `notes` 時收進去，否則整個檔案被拒絕且不寫出 JSON。
- 追蹤視圖轉 JSON：`node {skill 根}/scripts/tracking_migrate.js migrate --book {書目錄} [--apply] [--force]`；`.md` 不改不刪，`_tracking-state.json` 主帳不動。
- 遷移覆蓋審計：`node {skill 根}/scripts/migration_audit.js --book {書目錄} [--json]`；列出沒有 JSON 兄弟的 Markdown（設定、大綱、追蹤），有缺就退出 1。
- **symlink 層跳過並警告**：`設定/`、`大綱/` 這類指到 `wiki-root/raw/` 的連結，改名等於把實體檔搬出 raw 樹；工具只回報，不動它。要搬就搬實體目標，再把連結指過去。
- 遷移後要人工處理的引用：工作區 `AGENTS.md`、wiki 頁、書內互相引用的 Markdown 連結、以及任何寫死的絕對路徑。工具會把含舊名的檔案列成 warnings，不自動改。
- 回滾：改名是逐項可逆的；先抄一份目錄清單（工具輸出的 plan 即清單）再 `--apply`。

## 八點五、拆文產物樹（deconstructions/{書}/）

拆文是分析產物，不是書稿，但形狀照同一套規則：資料夾英文、舊名可讀、寫入只寫英文。短篇拆文用同一棵樹的根層。

| 結構名 | 寫入（唯一） | 讀取相容（舊名） |
|---|---|---|
| 原文 | source/ | 原文/ |
| 逐章拆解 | chapters/ | 章節/、章节/ |
| 劇情 | plot/ | 劇情/、剧情/ |
| 角色 | characters/ | 角色/ |
| 設定 | settings/ | 設定/、设定/ |
| 人物關係圖 | relations/ | 人物關係圖/、人物关系图/ |
| 報告 | report.md | 拆文報告.md、拆文报告.md |
| 概要 | summary.md | 概要.md |
| 快速預覽 | preview.md | 快速預覽.md、快速预览.md |
| 情節節點（短篇） | plot-points.md | 情節節點.md、情节节点.md |
| 寫作手法（短篇） | craft.md | 寫作手法.md、写作手法.md |

書內 `benchmarks/{書}/` 是拆文產物的複本，同樣用 `chapters/`、`plot/`、`characters/`、`settings/`、`style.md`、`report.md`。解析在 `layout.js` 的 `resolveDeconstructionLayout()` 與 `resolveBenchmarkLayout()`，測試在 `scripts/tests/deconstruction-layout.test.mjs`。

## 九、腳本接線現況

以下腳本已改走 `layout.js`，不再自帶中文目錄常量；`story-review` 與 `story-import` 的共用副本已與 `story-long-write` 對齊（同時帶上繁簡欄位別名）。

- story-long-write：`tracking_commit.js`、`wordcount_core.js`、`storyctl.js`（經前兩者）、`build_writer_prompt.js`、`build_architect_brief.js`、`check-outline-copy.js`、`check-outline-contract.js`、`author_memory_commit.js`。
- story-review：`tracking_commit.js`、`wordcount_core.js`。
- story-import：`tracking_commit.js`、`wordcount_core.js`、`check-outline-contract.js`、`build_outline_brief.js`。
- story-short-write：`check-phase2-contract.js`、`check-delivery-contract.js`、`check-outline-copy.js`、`slice-genre-pack.js`、`author_memory_commit.js`。
- 書目錄判定統一：`style-whitelist.js`（story-deslop、story-long-write、story-review、story-short-write）、`check-outline-contract.js` 的書根、story-assets 的 `check-assets.js`、story-long-write 的 `writer-prompt-benchmark.js` 都改問 `layout.js`（`bookDirectoryRole()`、`BOOK_DIRS`、`WORKSPACE_DIRS`、`DECONSTRUCTION_FILES`），不再自帶中文字面。`layout.js` 也因此散發到 story-deslop。
- 四個 `check-ai-patterns.js` 副本：短篇判定改認 `manuscript.md`、`settings.md`、`sections.md` 與舊名並存。
- `check-ai-patterns.js`、`check-degeneration.js`、`normalize-punctuation.js`、`style-whitelist.js`、`aggregate-rank.js`、`cdp-utils.js`、`outline_view.js`、`check-outline-contract.js`、`check-outline-copy.js` 的正本在 `shared/scripts/`，由 `shared/manifest.json` 散發到各 consumer；skill 内的副本是生成物，不進版控。
- `layout.js` 本身拆成三檔，都是 `shared/scripts/` 的正本、都由 manifest 散發：`layout-shape.js` 只放名字與形狀資料（不碰檔案系統）、`layout-resolver.js` 把形狀解析成路徑與 config、`layout.js` 是組合根並保留 CLI。呼叫端仍只 require `layout.js`，它再匯出兩者。
- 每個 `scripts/` 目錄加 `package.json`（`"type": "commonjs"`），讓腳本在 repo 內可直接執行；部署後的專案本就不帶 `type: module`，行為不變。

文档层：56 份 md 的路徑字面已改英文樹，story-setup 的 agent-references 鏡像與 deslop 共享副本同步並核過哈希。

外掛層：`creative-paths.ts` 的目錄常量、`workspace-route.ts` 的書籍識別與追蹤狀態路徑、`native-hooks.ts` 的正文路徑解析／細綱定位／追蹤與導入標記／短篇硬門禁、工作台分組與 `file-activity.ts` 標籤，全部新舊並認。

尚未接線：`story-long-analyze` 的拆文產物樹（`拆文庫/{書}/` 底下的 `章節/`、`劇情/`、`角色/`、`設定/`、`原文/`）自成一套結構，不在本契約的書目錄範圍；要一併英文化需先定那棵樹的對照表。

## 十、各 skill 的影響面

- **story-long-write**：目錄樹的主人。flow-*、tracking-protocol、agent-calls、benchmark-recall 全部改走本契約；scripts 內的路徑一律經 `layout.js`。
- **story-director**：只寫 `outline/storyboard-{NNN}.json`；細綱由主會話按 `flow-storyboard.md` 的映射表投影，角色不代寫細綱。
- **story-setup**：建專案與部署時寫入 `.story/config.json`；`references/agent-references/` 是 story-long-write 的鏡像，改源檔後同步。
- **story-import**：匯入時一次建好英文樹；拆文來源改讀 `deconstructions/`。
- **story-review／story-deslop／story-long-analyze／story-short-write／story-short-analyze**：只讀寫自己碰到的層，同樣經解析器；不得自帶一套中文常量。
- **story-assets**：只寫 `settings/visual-assets.md`，條目與 `CH{三位章號}-S{場次}` 對齊；不寫下游提示詞檔。
- **story-image-prompts**：只寫 `settings/visual-prompts.md`，`IMG-...` 條目對應 `visual-assets.md` 的條目名；封面（含書名筆名）仍歸 `story-cover`，本 skill 只產無字圖提示詞。
- **story-illustrate**：只寫 `illustrations/`（`IMG-<編號>_v<N>.png` 與同名 `.prompt.txt`），不改提示詞與設定；封面仍歸 `story-cover`。
- **story（總入口）／story-cover／story-publish／story-long-scan／story-short-scan**：文件提到路徑處照本契約改寫，不新增邏輯。
- **DSH 外掛**：`packages/dsh-plugin/src/creative-paths.ts` 是外掛側的同一份契約，必須同時認英文與舊名，否則工作台看不到新目錄。它的目錄與檔名家族不手寫：由 `scripts/sync-layout-contract.mjs` 從 `shared/scripts/layout.js` 的 `WORKBENCH_CONTRACT` 生成 `packages/dsh-plugin/src/creative-paths.contract.generated.ts`，`pnpm layout:contract:check` 抓漂移。

## 十一、驗收

改完任一個 skill，跑這四項才算完成：

1. `node --check` 過全部改過的腳本。
2. `node .../layout.js --probe {書目錄}` 對一本舊書與一本新書各印一次，路徑全中。
3. `node .../migrate-layout.js --project {書目錄}` 乾跑，舊書的計畫列出、新書為空計畫。
4. 對舊書跑一次只讀腳本（例如 `storyctl.js chapter check` 或 `wordcount_core` 的統計），行為與改動前一致。
