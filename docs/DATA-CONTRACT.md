# 資料契約

> 讀者是第一次接觸本專案的開發者與 Agent。這份文件說「書內資料長什麼樣、誰是真相、怎麼驗證」；逐欄位定義在各 kind 的 `*.schema.json`。

## 一、適用範圍

契約管的是**書內產物**：`settings/`、`outline/`、`tracking/`、`.story/` 下的結構化資料。

唯一的 Markdown 產物是**章節正文**（`chapters/` 的散文）。其餘一律 JSON。這條規則寫在 `AGENTS.md` 的「資料與介面契約」。

## 二、三種名字

- **結構名**：資料夾與系統檔，固定英文，例如 `settings/`、`_tracking-state.json`。書名資料夾例外，可以是任何語言。
- **章節檔名**：作者面命名，例如 `chapters/第001章_章名.md`。
- **設定檔名**：`settings/`、`outline/`、`tracking/` 下的文件檔名。預設英文，可由 `.story/config.json` 的 `spec_file_names` 切換；讀取端三種都認。

詳細規則見 `story-long-write/references/artifact-layout.md`。

## 三、Envelope 與命名

每份 JSON 文件：

- `schema_version`：整數。
- `kind`：kebab-case 的類別名，例如 `bible-index`、`character`、`volume-outline`。
- `id`：需要身分時才有；單例可省略或為 null。
- 其餘欄位放在 `sections` 或文件自己的段落。

命名規則：

- 持久化欄位：`snake_case`。
- `kind` 值：`kebab-case`。
- JSON Schema 的 `$defs`：`PascalCase`。
- 一個概念一個詞；同義詞不算命名。

歷史例外：`story-sim` 曾用 camelCase 並以 `x-naming-exception` 豁免。現已全部改成 snake_case，`$` 前綴的 Markdown bridge 鍵也改成 `md_*`，沒有命名例外。

## 四、Core 物件

共用定義在 `story-proposal/references/data/core.schema.json`（`$id: oh-story/core/v1`）：

- `Text`、`Identifier`、`Target`、`Ref`、`Notes`、`Rejection`、`Finding`。

Kind schema 以外部 `$ref` 重用它們，不各自複製。驗證器 `json-schema.js` 支援以 `$id` 註冊的跨檔 `$ref`。

## 五、Kind 家族

- 設定：`character`、`faction`、`world`、`premise`、`synopsis`、`prose-style`、`relationship-map`、`visual-setting`、`image-prompt-set`。
- 索引：`setting-index`。
- 大綱：`book-outline`、`volume-outline`、`chapter-card`、`scene-plan`。
- 追蹤：`tracking-state`（外部主帳）、`tracking-context`、`tracking-foreshadow`、`tracking-record`、`tracking-character`、`tracking-timeline`、`tracking-event`、`tracking-knowledge`、`tracking-secret`、`tracking-promise`、`tracking-relation`、`tracking-character-state`、`tracking-open-thread`。
- 書級狀態：`book-config`、`candidate`、`settings-log`、`proposal`。
- 成人向：`adult-scene`。

每份 schema 在 `story-proposal/references/data/`（或擁有它的 skill 的 `references/data/`）。

## 六、候選、接受與否決

每個 kind 的每個段落都可以走：

1. candidate：AI 只寫提案。
2. accept：全部接受或部分接受。
3. reject：附理由，候選永久保留。
4. accepted_pool：已接受值，不是第二個儲存體，而是帳本的投影。

提案存在 `.story/proposals/{pending,accepted,rejected}/`。同一 target 加同一內容指紋不得重提。被否決的提案會在下次生成前注入提示詞。

## 七、成人向模板

- 書級：`premise.adult_profile`，含 `rating`、`audience`、`warnings`、`consent_model`、`language`、`all_actors_adult`。
- 角色：`character.adult`，含 `actor_age`、`body`、`experience`、`fetish`、`sensitivity`、`limits` 等。
- 場景：`adult-scene`，參與者的 `actor_age` 必須 >= 18。

硬門檻有兩層：schema 的 `minimum: 18`，以及 `story-bible check` 的 `adult-minor`／`adult-age-mismatch`。所有涉及親密的角色都是成年虛構角色。

設計理由與完整模板見 `.agents/notes/proposed/architecture/2026-12-13-r18-japanese-novel-template.md`。

## 八、舊名相容

- 讀取時接受舊 Markdown 與舊鍵名；寫入只寫 JSON 與新鍵名。
- 舊名到新名的對照只有一份：`shared/references/data/migration-map.json`。
- `.md` 原檔是只讀遺產，遷移工具不刪除它們。

## 九、共用資產

- 單一來源：`packages/knowledge/oh-story/shared/`。
- Consumer 登記在 `shared/manifest.json`。
- `pnpm assets:check:shared` 驗證每份副本一致，並抓出未登記的孤兒副本。
- 不把共用腳本複製給沒有使用的 skill。

## 十、驗證

```bash
node scripts/check-oh-story-schemas.mjs packages/knowledge/oh-story   # schema 命名與形狀
pnpm test:json-schema                                                 # 零依賴驗證器
pnpm test:schemas                                                    # schema lint 測試
node packages/knowledge/oh-story/skills/story-long-write/scripts/migration_audit.js --book <書目錄>
pnpm verify                                                          # 全部門檻
```

`migration_audit` 會列出：沒有 JSON 兄弟的 Markdown、必要段落為空的文件、以及 body 餘量；未交代的 body 會讓它退出 1。
