# antqueen-chronicle：概念檔與編年史切片範例書

這是刻意裁剪過的固定測試素材（fixture），取自《蟻后的前夜》，只保留「母權社會／氏族制度」一條概念切片，用來展示 `settings-compile.js` 的完整鏈路：概念檔（`Concept.Document`）經 `compile` 編出分類編年史與全書編年史，再經 `project` 按日期範圍投影。章節正文、追蹤檔、其他設定檔都不在這裡。

## 檔案來源

- `settings/world/concept/母權社會_0000_氏族制度.json`：概念檔（`kind: concept`，x-tag id `c4c0127a504095be`）只留語意中繼資料與 `review_id`；`accepted`／`candidate`／`rejected` 三個 phase 群在 `.story/reviews/concept/c4c0127a504095be.json`（`Review.Document`）。內容取自實際書目錄 `github.work.novel.antqueen_2029/wiki-root/raw/蟻后的前夜/設定/world/concept/母權社會_0000_氏族制度.json`（V1，2026-12-09，status draft），時間窗取自同目錄 `world/總綱.md`（V8）的第八節「社會制度三段」與第十一節「時間軸錨點」。

裁剪與轉換規則（所有被引用的原話含 x-tag 標記一律逐字保留，不改寫）：

- `raw_inputs`：原檔「發想原文」節的五行（四條 v1 角色構想加作者否決註）逐字保留在 Review 帳本的 `raw_inputs`，`source` 記來源指標，`at` 取自來源檔名或註記日期。
- `accepted`：原檔沒有 phase（「生效時間：未定」），fixture 依總綱 §八 的權威分期把「效果 Reviewed／Suggested」內容排入兩個已接受時間窗：
  - 2034–2038（後五年）：總綱逐字片段「氏族取代公司與政府。」，加原檔 `效果 Suggested` 的 E1、E2 兩條（「E1」「E2」標籤移入 `effect_id`，正文逐字保留，含 `[KNOWN]` 標記）。
  - 2039–9999（元年起，開放式）：總綱逐字片段「女權氏族社會完成；貞操觀逆轉；乳汁成為階級憑證。」，加總綱 §九 禁令九逐字片段（男性不能行授印之儀，因此不能建立女性家臣團體系）。
- `rejected`：保留一條 phase（0000–9999），四條 effect 就是上面四條 v1 角色構想的逐字原文，條目的 `reason` 逐字引用作者否決語「不行，四個是同一個概念。就是要借  D&D 的黑暗精靈女性氏族的運作方式。（2026-12-09）」。
- `candidates`：留空。原檔的「生效/失效」未定欄與「x-tag tags line」產生節未保留（概念契約以 phase 表達時間窗）。

## 腳本產生（不手改）的檔案

- `settings/world/chronicle/母權社會.json`：分類編年史（`kind: topic-chronicle`，一個分類詞一份），條目由兩個 accepted phase 展平、依故事日期排序。
- `settings/world/chronicle/YEAR_MON_DATE.json`：全書編年史（`kind: chronicle`，固定檔名），混合同書所有概念的條目；本 fixture 只有母權社會一個概念，故內容與分類檔的 entries 相同。
- `outline/volume-01.chronicle.json`：卷綱投影（`kind: chronicle-projection`，`range: 2034–2039`），是給卷綱引用的獨立 JSON；本 fixture 全部 5 條都落在範圍內。

本範例證成：已接受 phase 會展平進編年史（5 條 entries），rejected phase 只留在 Review 帳本、不進編年史；投影按時間窗重疊過濾。

## 如何驗證

從本 fixture 根目錄（`scripts/demo-fixtures/story/antqueen-chronicle/`）執行（`<repo>` 為本 repo 根目錄）：

```sh
node <repo>/packages/knowledge/oh-story/skills/story-long-write/scripts/settings-compile.js compile --book .
node <repo>/packages/knowledge/oh-story/skills/story-long-write/scripts/settings-compile.js project --book . --from 2034 --to 2039 --out outline/volume-01.chronicle.json
```

第一條應輸出 `compiled 1 class file(s), 5 entries -> .../settings/world/chronicle/YEAR_MON_DATE.json`；第二條的範圍 2034–2039 覆蓋兩個已接受 phase，應輸出 `projected 5 entries -> .../outline/volume-01.chronicle.json`。兩條都 exit 0，冪等重跑結果不變。

再用 `json-schema.js` 驗證（概念檔對 `story-concept/references/data/concept.schema.json`；Review 帳本對 `review.module.schema.json` 的 `$defs Review.Document`；分類編年史的 entries 對 `chronicle.schema.json` 的 `$defs Chronicle.Entry`，文件級對 `topic-chronicle.schema.json`；全書編年史對 `chronicle.schema.json`；投影對 `chronicle-projection.schema.json`；core 以 `oh-story/core/v1`、chronicle 以 `oh-story/chronicle/v1` 作為外部 `$ref`）：

```sh
node -e '
const fs = require("node:fs");
const jsonSchema = require("<repo>/packages/knowledge/oh-story/shared/scripts/json-schema.js");
const load = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const core = load("<repo>/packages/knowledge/oh-story/skills/story-long-write/references/data/core.schema.json");
const chronicleSchema = load("<repo>/packages/knowledge/oh-story/skills/story-long-write/references/data/chronicle.schema.json");
const refs = { "oh-story/core/v1": core, "oh-story/chronicle/v1": chronicleSchema };
const report = (label, schema, value) => {
  const errors = jsonSchema.validate(schema, value, schema, "$", refs);
  console.log(errors.length === 0 ? "PASS " + label : "FAIL " + label + "\n" + errors.join("\n"));
};
const conceptSchema = load("<repo>/packages/knowledge/oh-story/skills/story-concept/references/data/concept.schema.json");
report("concept 母權社會_0000_氏族制度.json -> concept.schema.json", conceptSchema, load("settings/world/concept/母權社會_0000_氏族制度.json"));
const topicDoc = load("settings/world/chronicle/母權社會.json");
const entryDef = chronicleSchema.$defs["Chronicle.Entry"];
const entryErrors = topicDoc.entries.flatMap((entry, i) => jsonSchema.validate(entryDef, entry, chronicleSchema, "$.entries[" + i + "]", refs));
console.log(entryErrors.length === 0 ? "PASS 分類編年史 母權社會.json 的 entries -> chronicle.schema.json $defs Chronicle.Entry（" + topicDoc.entries.length + " 條）" : "FAIL entries\n" + entryErrors.join("\n"));
const topicSchema = load("<repo>/packages/knowledge/oh-story/skills/story-long-write/references/data/topic-chronicle.schema.json");
report("分類編年史 母權社會.json -> topic-chronicle.schema.json（文件級契約）", topicSchema, topicDoc);
report("全書編年史 YEAR_MON_DATE.json -> chronicle.schema.json", chronicleSchema, load("settings/world/chronicle/YEAR_MON_DATE.json"));
const projectionSchema = load("<repo>/packages/knowledge/oh-story/skills/story-long-write/references/data/chronicle-projection.schema.json");
report("投影 projection.json -> chronicle-projection.schema.json", projectionSchema, load("outline/volume-01.chronicle.json"));
'
```

預期與實際結果：五項檢查全部 PASS（計數口徑：檢查項 5 項、編年史條目 5 條）。

一點契約說明：分類編年史 `母權社會.json` 的 `kind` 是 `topic-chronicle`，它的文件級契約是 `topic-chronicle.schema.json`；`chronicle.schema.json` 對它的約束在 `$defs Chronicle.Entry`（topic-chronicle 的 entries 正是 `$ref` 到它），所以對它的驗證分兩層做：逐條 entries 對 `Chronicle.Entry`、整份文件對 `topic-chronicle.schema.json`。拿 `chronicle.schema.json` 驗整份分類檔会在 `kind`（`const "chronicle"`）與多出的 `topic`／`category` 欄位上必然失敗，那是契約設計，不是素材缺陷。全書編年史 `YEAR_MON_DATE.json` 則直接對 `chronicle.schema.json` 通過。
