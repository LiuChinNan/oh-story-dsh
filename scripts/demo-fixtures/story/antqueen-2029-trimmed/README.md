# antqueen-2029-trimmed：來源書第 21–23 章的新章延伸具（overlay）

本 fixture 只存差異：底册是本 repo 的遷移副本 `蟻后的前夜`（第 1–13 章正文、第 13 章
主帳、設定層與 Review 帳本），本具新增的是外部來源書
`../github.work.novel.antqueen_2029/蟻后的前夜/` 裡**尚未進入底册的新章第 21–23 章**
與對應的大綱列。`fixtureDir("antqueen-2029-trimmed")` 會把底册材料化到暫存目錄再疊上
這些檔，測試拿到的是完整書；repo 裡不複製第二份 388 KB 的底册。

## 為什麼是 overlay，不是 standalone

第 21–23 章是同一本書的延續：登場角色只有江戸冴子與淺倉悠真兩個具名角色（正文的
`x-tag full_name` 只有这两位），設定卡、世界觀與 Review 帳本底册全都有，逐字可用。
獨立具要把底册的 `settings/`、`tracking/`、`.story/reviews/` 全複製一遍，正是
overlay 慣例（`scripts/tests/helpers/fixture-overlay.mjs`）要避免的重複。
`overlay.json` 的 `remove` 是空陣列：選定章節需要底册的全部路徑，本具不改寫、不刪除
底册任何檔案，也沒有與 remove 同路徑的提供檔。

## 收（trimmed，逐字裁入）

- `chapters/第021章_三指寬的妒嫉.md`、`chapters/第022章_排演過的每一步.md`、
  `chapters/第023章_汗不會那樣往下走.md`：自來源書逐字複製（copy，未改一字）。
  三章是來源書 2026-12 重寫後的現行版（正文帶 `<p id= point=>` 標記與 `x-tag`），
  與底册第 1–13 章的舊標記形制不同，這正是它對測試的價值之一。
  R-18 白描尺度與底册同書同級；依 repo 規則，場景動作者都是成年虛構角色
  （江戸冴子在設定卡與主帳裡都是十八歲，淺倉悠真同）。

## 不收（與理由）

- 第 24–26 章：任務上限三章，且第 21–23 章已是來源書細綱的完整一個區間（同檔三張章卡）。
- 來源的 `outline/卷綱_*、大綱、細綱_第021-026章_*`：舊三層格式、`$meta.status` 是
  draft、細綱檔 192 KB 內大半是待修清單，不屬現行 Sequence／ChapterCut 契約。
- 來源的 `追踪.old/`、`正文.old/`：舊格式存證（`上下文.md`、`角色状态/*.md` 等已退役的
  視圖），且逐章記錄只到第 013 章。
- `.story/work/`：fixture 規則，一律不收。

## 由底册派生（derived，非來源檔案）

- `outline/sequence-001.json` 與 `outline/chapter-cuts.json`：底册兩檔逐字保留，
  每章各加一列 scene／beat／cut（照底册自己的最小形制：summary 即章名、一列一 beat），
  `parts[0].summary` 改寫為含第 21–23 章的一句，`chapter_budget` 13→16、
  `word_budget` 39000→48000（16×3000 的機械延伸）。`revision` 不動。
- 設定層與 Review：零新增。登場角色與底册設定卡完全重合。

## tracking 的決定：不生成，不複製

主帳沿用底册的第 13 章底账，**沒有**為第 21–23 章生成追蹤。理由與實測：

1. 主帳是逐章稠密的帳：第 1 到最後一章每章都要有 delta 與逐章記錄。要在本具裡放
   第 21–23 章的真實狀態，就得補出第 14–20 章的記錄，那超出三章上限；只放三章則
   帳本出現斷帳。
2. 來源書自己的帳也只到第 13 章（`追踪.old/逐章记录/` 只有第 001–013 章），第 21–23 章
   沒有可重生的來源狀態；用 `tracking_commit.js draft` 生成等於替來源正文另編狀態，
   違反搬運保真與「不手編 tracking 條目」的規則。
3. 實測（見下方指令）：不加新帳的疊加具通過所有嚴檢查——`tracking_commit.js check
   --strict` exit 0、零 warning（帳本身就是底册那份健全底账）；`book_lint --strict`
   0 error，唯一的 N008 warning 正好列出被裁掉的第 14–20 章，沒有任何规则報
   「第 21–23 章沒有帳」。

因此材料化後的書是「正文領先於主帳」的導入場景：一份到第 13 章的完整底账，加三段
尚未入帳的現行格式正文。需要「已入帳的小書」請用 `antqueen-sub-*` 群。

## 指令與實測輸出（本 repo 根目錄）

```sh
node --test scripts/tests/fixture-overlay.test.mjs
node --test scripts/tests/fixture-language.test.mjs scripts/tests/book-fixtures.test.mjs
node -e 'import("./scripts/tests/helpers/fixture-overlay.mjs").then(async ({fixtureDir})=>{
  const {spawnSync}=require("node:child_process");const b=fixtureDir("antqueen-2029-trimmed");
  const L="packages/knowledge/oh-story/skills/story-long-write/scripts/";
  for(const a of[[L+"book_lint.js","--project",b,"--strict","--json"],
                 [L+"tracking_commit.js","check","--project",b,"--strict"],
                 [L+"settings-compile.js","check","--book",b],
                 [L+"sequence_view.js","--book",b,"--chapter","21","--json"]]){
    const r=spawnSync(process.execPath,a,{encoding:"utf8"});console.log(r.status,(r.stdout||"").slice(0,80));}})'
```

實測：overlay 測試 5 pass 0 fail；語言與 registry 測試 10 pass 0 fail；
`book_lint --strict` 0 error、1 warning（N008：14–20，即刻意裁掉的區間）；
`tracking_commit check --strict` exit 0 且 `{"warnings":[],"drift_warnings":[]}`；
`settings-compile check` OK；`sequence_view.js` 對第 13、21、22、23 章都 exit 0
（大綱兩層能被讀取端解析）。
