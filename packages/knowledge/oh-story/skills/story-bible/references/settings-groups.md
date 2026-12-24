# settings-groups：設定集分組、名稱正規化與索引格式

## 一、分組

- `characters` → `settings/characters/`（舊名 `角色/`）。標籤「角色」。
- `factions` → `settings/factions/`（舊名 `勢力/`、`势力/`）。標籤「勢力」。
- `world` → `settings/world/`（舊名 `世界觀/`、`世界观/`）。標籤「世界觀」。

一個 `.md` 檔就是一個條目。底線開頭的檔案不算條目。

## 二、條目的名字

1. frontmatter 的 `name`，有值就用它。
2. 否則用檔名去掉 `.md`。

別名來自 frontmatter 的 `aliases`（或 `alias`）：可以是 `[a, b]` 陣列，也可以是 `a、b` 或 `a,b` 字串。

一句話簡介取內文第一個非空、且不是 `#`、`>`、`<!--` 開頭的行，截到 80 字。

## 三、重複判定

- 嚴格重複：去掉空白、標點（`・·•-—_()（）「」『』＝`）並轉小寫後相同。例：`艾爾特雷門多` 與 `艾爾・特雷門多`。
- 近似重複：嚴格正規化後，只差一個層級後綴（`星系`、`星域`、`星區`、`市`、`家`）。例：`凱利姆` 與 `凱利姆星域`。
- 同一組至少要來自兩個不同的檔案。單一條目的 name 與自己的 alias 相同不算重複。
- 近似組必須包含至少兩個不同的嚴格名稱，否則只算嚴格重複。

只列出，不合併。

## 四、遷移

`bible.js migrate --book <dir> [--group <group>] [--apply] [--force]`

- 掃描 `settings/{characters,factions,world}/*.md`，包成 `{ schema_version: 1, kind, id, body, sections: {} }`。
- `body` 是原 Markdown 全文，逐字保留；frontmatter 也在裡面，不遺失。
- 寫入同目錄的 `<id>.json`；`.md` 不改、不刪，只讀遺產。
- 預設乾跑。`--apply` 才寫。既有 JSON 內容不同時回 `conflict`；`--force` 才覆蓋。
- 之後的結構化抽取（把 `body` 拆進 sections）是後續提案，不在遷移裡自動做。

`bible.js structure --book <dir> --target <kind:id> [--apply]`

- 把已遷移 JSON 的 `body` 依 Markdown 標題拆進宣告的 sections。
- 目前支援 `character`、`faction`、`world`。`character` 的段落是 `logline`、`appearance`、`psyche`、`voice`、`relations`、`arc`、`notes`。
- 關係只收「名字對得上既有角色檔」的條目；其餘與未對應的標題一律留在 `notes.text`，不丟棄。
- 前置是 `migrate` 已產生 `<id>.json`；`.md` 仍不改。
- 提案門（與卷綱的 `volume-plan-gate.js`、分鏡投影的 `project_layers.js` 同一規則）：`--apply` 會改寫正典設定文件，所以凡是位元組真的變動的 target，都要有一份已接受的提案覆蓋它的邏輯 target——`premise`、`synopsis`、`prose-style`、`relationship-map`、`visual-setting`、`image-prompt-set`，或 `character:<id>`／`faction:<id>`／`world:<id>`。比對條件是正規化後的 target 字串相同、`item_status` 是 `accepted`，且 op 是寫入類（`create`／`replace`／`append`；`delete` 不開門）。
- 任何一個會變動的 target 缺少提案時，整個指令在任何寫入前就被拒絕：設定文件與 Review 帳本一個位元組都不動，stderr 印出下一步（`proposal.js create` → `proposal.js accept` → 重跑 `structure --apply`），退出碼 1。
- 不受門管：要寫出的位元組與磁碟上既有檔案完全相同的 target（冪等重寫）、`missing`／`unsupported` 的 target，以及所有乾跑。

## 五、索引格式

`settings/_index.json`，`kind: "setting-index"`，schema 在 `references/data/setting-index.schema.json`：

```json
{
  "schema_version": 1,
  "kind": "setting-index",
  "generated_by": "story-bible",
  "counts": { "characters": 6, "factions": 0, "world": 2, "settings": 8, "drafts": 0 },
  "entries": [
    { "group": "characters", "label": "角色", "name": "林晚", "aliases": ["晚晚"], "category": "", "status": "", "summary": "主角", "path": "settings/characters/林晚.md" }
  ],
  "duplicates": [
    { "key": "凱利姆", "loose": true, "suggest": "settings/world/凱利姆.md", "members": [{ "name": "凱利姆", "path": "settings/world/凱利姆.md" }, { "name": "凱利姆星域", "path": "settings/world/凱利姆星域.md" }] }
  ]
}
```

- 排序：角色、勢力、世界觀，組內按檔名。
- 不含日期，重跑必須位元組相同。
- 索引是 JSON 文件，`kind` 是它的獨立身分；`counts`、`entries`、`duplicates` 各有 `$defs`。
