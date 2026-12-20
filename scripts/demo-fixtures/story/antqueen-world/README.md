# antqueen-world：世界觀與勢力切片範例書

這是刻意裁剪過的固定測試素材（fixture），取自《蟻后的前夜》，只保留世界觀與勢力兩條切片，用來展示 `bible.js migrate` 把 Markdown 設定檔遷移成 JSON 契約文件，以及世界觀與勢力文件各自連同其外部 Review 帳本的完整鏈路。章節正文、追蹤檔、其他設定檔都不在這裡。

## 檔案來源

兩個 Markdown 原始檔逐字節複製自實際書目錄 `github.work.novel.antqueen_2029/wiki-root/raw/蟻后的前夜/設定/` 下的 `world/總綱.md`（V8，2026-12-09）與 `factions/江戸氏一族.md`（V4，2026-12-08），再做裁剪：

- `settings/world/總綱.md`：保留 frontmatter、標題，以及三個段落（一句話 1 行、世界硬性禁令前 3 條、時間軸錨點前 3 條）。
- `settings/factions/江戸氏一族.md`：保留 frontmatter、標題，以及三個段落（議席與地格 1 條、成立人命名制前 3 條、內部規矩 3 條）。

裁剪規則：所有內容行（含 x-tag 標記）一律逐字複製，不改寫、不補寫。只有段落標題換成 `migration-map.json` 認得的段落名（例如「一之二、一句話」改為「一句話」、「九、世界硬性禁令」改為「規則」、「議席與地格」改為「基本資料」），讓遷移能把段落映射進契約段落，而不是全部掉進 notes。原檔的「x-tag tags line」產生節與效力依據列未保留。

腳本產生（不手改）的檔案：

- `settings/world/總綱.json`：世界觀文件（`kind: world`），含 `sections.logline`、`sections.laws`、`sections.notes` 與 `sections.review_id`。
- `settings/factions/江戸氏一族.json`：勢力文件（`kind: faction`），含 `sections.identity`（`identity.name` 是文件的 x-tag 身分，`structureFaction` 直接取 `document.id`，這是世界觀與勢力成為 x-tag 實體後的產物）、`sections.goals`、`sections.norms`、`sections.notes` 與 `sections.review_id`。
- `.story/reviews/world/c04e7553fa9deee7.json`：總綱的外部 Review 帳本（core `$defs.Review.Document`，subject 為 `world:1236187cd569d7d7`）。
- `.story/reviews/faction/971533864af9e513.json`：江戸氏一族的外部 Review 帳本（subject 為 `faction:528b547c87d30c77`）。

帳本 id 由 `review-ledger.js` 以 `mintXTag('reviews.id', <kind> + ':' + <文件 x-tag>)` 鑄出，按 kind 分層放在 `.story/reviews/<kind>/<id>.json`；文件與帳本靠 `sections.review_id = review:<id>` 連結。角色文件同樣接帳本。

## 身分（一律本地鑄造，2026-12-20 重建）

所有 x-tag 都是 `x-tag.js` 現場鑄造的結果，不手寫十六進位。舊版的世界帳本是以 slug 鑄的（`31f44a2e0f58bff2`，subject `world:總綱`），與現行規則（以文件 x-tag 鑄）不符，已刪除、不留別名：

- 世界觀 `world.id` 總綱：`1236187cd569d7d7`（不變）。
- 世界帳本：`31f44a2e0f58bff2` → `c04e7553fa9deee7`（= `reviews.id` 對 `world:1236187cd569d7d7`）；subject `world:總綱` → `world:1236187cd569d7d7`。
- 勢力 `factions.id` 江戸氏一族：`528b547c87d30c77`（不變）。
- 勢力帳本：新增 `971533864af9e513`（= `reviews.id` 對 `faction:528b547c87d30c77`）；現行 `bible.js` 對 `faction` 同樣接帳本，舊版「勢力文件沒有 review 欄」的說法已失效。

## 本範例證成什麼

1. 世界觀與勢力的 Markdown 設定檔經 `bible.js migrate --apply` 產生各自的 JSON 文件，段落（logline／laws／identity／goals／norms／notes）由標題映射而來，未對應內容落進 notes。
2. 世界觀與勢力文件各得到一份外部審核帳本，`review_id` 與帳本的 `id`、`subject` 相互對應，且 id 一律由文件的 x-tag 現場鑄出；冪等重跑不會動它。
3. 勢力文件的「內部規矩」段落輸出 core `$defs.Norm` 形狀（文件內穩定 id `norm-001` 起、依原文順序，加逐字 `statement`），因此整份勢力文件通過 `faction.schema.json` 驗證。

## 如何驗證

從本 fixture 根目錄（`scripts/demo-fixtures/story/antqueen-world/`）執行遷移與帳本核對（`<repo>` 為本 repo 根目錄）：

```sh
node <repo>/packages/knowledge/oh-story/skills/story-bible/scripts/bible.js migrate --book . --group world --apply
node <repo>/packages/knowledge/oh-story/skills/story-bible/scripts/bible.js migrate --book . --group factions --apply
node <repo>/packages/knowledge/oh-story/skills/story-proposal/scripts/review.js check --review .story/reviews/world/c04e7553fa9deee7.json
node <repo>/packages/knowledge/oh-story/skills/story-proposal/scripts/review.js check --review .story/reviews/faction/971533864af9e513.json
```

`migrate` 重跑應全部 `unchanged`（冪等，一個位元都不動），`review.js check` 應 exit 0。

再用 `json-schema.js` 驗證產生的 JSON（world 對 `story-proposal/references/data/world.schema.json`，faction 對同目錄的 `faction.schema.json`，core 以 `oh-story/core/v1` 作為外部 `$ref`）：

```sh
node -e '
const fs = require("node:fs");
const jsonSchema = require("<repo>/packages/knowledge/oh-story/shared/scripts/json-schema.js");
const core = JSON.parse(fs.readFileSync("<repo>/packages/knowledge/oh-story/skills/story-bible/references/data/core.schema.json", "utf8"));
const refs = { "oh-story/core/v1": core };
for (const [schemaFile, docFile] of [
  ["<repo>/packages/knowledge/oh-story/skills/story-proposal/references/data/world.schema.json", "settings/world/總綱.json"],
  ["<repo>/packages/knowledge/oh-story/skills/story-proposal/references/data/faction.schema.json", "settings/factions/江戸氏一族.json"],
]) {
  const schema = JSON.parse(fs.readFileSync(schemaFile, "utf8"));
  const errors = jsonSchema.validate(schema, JSON.parse(fs.readFileSync(docFile, "utf8")), schema, "$", refs);
  console.log(docFile, errors.length === 0 ? "PASS" : errors.join("\n"));
}'
```

預期結果：兩份都 PASS。指令性檢查在 `scripts/tests/demo-fixture-world.test.mjs`：兩份文件的 id 必須等於本地鑄造結果，兩條 setting→帳本連結（含 subject 用 x-tag）與 Norm 條目形狀都在那裡驗證。
