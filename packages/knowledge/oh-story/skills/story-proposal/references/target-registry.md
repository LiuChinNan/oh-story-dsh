# target-registry：提案的目標身分與節點對照

> 誰讀：`story-proposal`、任何建立提案的寫作 skill、任何消費否決記憶的生成流程。
> 權威性：target kind 與 node 清單以 `scripts/proposal.js` 的 `TARGETS` 與 `NODES` 為可執行版本；本檔是給人讀的對照。

## 一、Target 的形狀

```json
{ "kind": "character", "id": "林晚" }
```

緊湊寫法 `character:林晚`。單例 target 沒有 id，例如 `synopsis`。

- `kind` 必須在 registry。
- 非單例必須有 id。
- id 不含 `..`、反斜線、NUL。只有 `plot-event` 允許 `/`（`<卷號>/<slot 或 eventId>`）。
- 數字型 id 正規化成整數：`volume-02` 的身分是 `volume-outline:2`。

路徑不是身分。同一個 target 在 `settings/` 或 `設定/`、在 `outline/chapter-007.md` 或 `outline/细纲_第7章.md` 都是同一個身分。

## 二、Target kinds

設定層：

- `book`（單例）：整書骨架；外部套用。
- `book.config`（單例）：`.story/config.json`。
- `rules.project`（單例）：CLAUDE.md／AGENTS.md 的 oh-story 管理塊；外部套用。
- `premise`、`synopsis`、`style`、`relationships`（單例）。
- `character:<名>`、`faction:<名>`、`world:<主題>`。
- `visual-assets`、`visual-prompts`（單例）。

大綱層：

- `book-outline`（單例）。
- `volume-outline:<卷號>`。
- `plot-event:<卷號>/<slot 或 eventId>`：卷綱或 story-sim 的一格事件；寫入落在該卷卷綱。
- `chapter-card:<章號>`。
- `scene-plan:<章號>`。

正文與追蹤：

- `chapter:<章號>`：正文。
- `tracking.state`、`tracking.context`、`tracking.foreshadow`（單例）。
- `tracking.timeline:<id>`、`tracking.character:<名>`、`tracking.personal:<slug>`、`tracking.record:<章號>`。
- `tracking-faction:<id>`、`tracking-world:<topic>`：派閥與世界觀的活狀態條目。

媒體：

- `illustration:<IMG>`、`cover`、`export.epub`：外部產物，只記決策。

## 三、Node 對照

① 開書層：

- `opening.book-create`：`book`、`rules.project`。
- `opening.core`：`synopsis`。
- `opening.book-outline`：`book-outline`。
- `opening.volume-outline`：`volume-outline`。
- `opening.chapter-outlines`：`chapter-card`。
- `opening.settings`：`character`、`faction`、`world`。
- `opening.rules`：`rules.project`。

② 卷層：

- `volume.chapter-outlines`：`chapter-card`。
- `volume.chapter.write`、`volume.chapter.deslop`、`volume.chapter.review`、`volume.chapter.revise`、`volume.chapter.adopt`：`chapter`。
- `volume.autopilot`：`chapter`。
- `volume.checkup`：`volume-outline`、`tracking.state`。
- `volume.settings-backfill`：`character`、`faction`、`world`、`tracking.character`、`tracking.state`。
- `volume.next`：`volume-outline`。

③ 收尾層：

- `closing.checkup`：`volume-outline`、`tracking.state`。
- `closing.settings-final`：`character`、`faction`、`world`、`tracking.character`、`tracking.state`。
- `closing.illustrate`：`illustration`。
- `closing.export`：`export.epub`。
- `closing.cover`：`cover`。

## 四、狀態

提案：`pending`、`partial`、`accepted`、`rejected`。

Item：`pending`、`accepted`、`rejected`。

- 全部 item accepted → 提案 `accepted`，搬到 `accepted/`。
- 全部 item rejected → 提案 `rejected`，搬到 `rejected/`。
- 混合 → 提案 `partial`，留在 `pending/`，未決 item 可再接受或否決。

節點決策由最新一次的提案投影：`nodeDecisions` 取每個 node 最大的 `attempt`。節點停在 `rejected` 或 `partial` 時，`retry --node {node} --reason "新方向"` 會列出該次被否決的項目與理由，加上新方向，供下一次生成使用；它不改帳本，下一次 `create` 才記成 attempt + 1。

## 五、否決記憶

`context --target {kind:id}` 或 `context --node {node}` 輸出：

```text
## 已否決提案（不要重提）
- [character:林晚｜prop-0012] 動機斷裂：讓林晚突然原諒主角。
```

- 同 target、同正規化內容指紋 → 建立提案時直接拒絕。
- 同 target、內容改寫後仍近似 → 以 token shingle 的 Jaccard 相似度判斷，超過 0.8 預設拒絕；item 附 `override_reason` 可越過，理由與時間記在提案紀錄的 `override`。
- 檢索排序：最近否決優先；預設最多 20 筆。
- 這是提示詞層的防線，不是保證；模型仍可能換句話重提。

## 六、段落與 accepted pool

每個 item 可帶 `section`。段落清單不是手抄的常數，而是來自該 kind 的 schema（`references/data/<kind>.schema.json` 的 `sections.properties`）。目前有 schema 的 kind：

- `character`：`logline`、`appearance`、`psyche`、`voice`、`relations`、`arc`、`notes`。
- `faction`：`logline`、`identity`、`goals`、`norms`、`stance`、`hierarchy`、`succession`、`claims`、`notes`。
- `world`：`logline`、`laws`、`cost`、`reveal`、`dramatic_role`、`notes`。
- `volume-outline`：`chapter_range`、`intent`、`emotional_arc`、`chapter_list`、`event_plan`、`promises`。

沒有宣告 section 的 kind 只能寫整份文件（`section: null`）。

`pool --target {kind:id}` 把帳本投影成：

- `candidates`：這個 section 的所有候選，含 `proposal_id`、`item_id`、`value`、`status`、`reason`、`at`。
- `accepted_pool`：其中 status 為 accepted 的候選，依時間排序。
- `current`：`accepted_pool` 的最後一個值；沒有就是 null。

被否決的候選不會消失：它留在 `candidates`，也留在拒絕記憶裡。

## 七、物化

`materialize --target {kind:id} [--apply]` 把 `accepted_pool` 的 `current` 寫成該 kind 的 JSON 文件。路徑一律用 canonical 英文目錄：

- 設定條目：`settings/characters/{id}.json`、`settings/factions/{id}.json`、`settings/world/{id}.json`。
- 設定單例：`settings/premise.json`、`settings/synopsis.json`、`settings/style.json`、`settings/relationships.json`、`settings/visual-assets.json`、`settings/visual-prompts.json`。
- 大綱：`outline/outline.json`、`outline/volume-{NN}.json`、`outline/chapter-{NNN}.json`、`outline/scene-plan-{NNN}.json`（場景計畫；`outline/storyboard-{NNN}.json` 是 director 的分鏡，不是提案目標）。
- 文件形狀：`{ schema_version: 1, kind, id, body?, sections }`。`kind` 是 target kind 的 kebab-case 投影（`volume-outline` → `volume-outline`）。
- 每個 kind 用自己的 schema 驗證（`character.schema.json`、`faction.schema.json`、`world.schema.json`、`volume-outline.schema.json`）；沒有專屬 schema 的 kind 才用 `document.schema.json`。
- `sections`：每個段落 id 對應 `current`；沒有接受值的段落不出現。
- `body`：沒有 section 的整份文件候選被接受時放這裡。
- Schema：`references/data/document.schema.json`。
- 舊的 `.md` 條目不會被刪除；它是只讀遺產，JSON 是新的寫入目標。
- 不支援物化：`chapter`（正文是 prose）、`tracking.*`（主帳只由 `tracking_commit.js` 寫）、`plot-event`（事件是卷綱的段落，透過 `volume-outline` 物化）、外部產物（`cover`、`export.epub`、`illustration`、`book`、`rules.project`）。

## 八、JSON 慣例
- 持久化欄位用 snake_case：`schema_version`、`item_id`、`after_sha256`、`created_at`。這與 `tracking/_tracking-state.json` 一致；`story-sim` 的 camelCase 是既有例外。
- CLI 的 `--json` 輸出用 `{ "schema": "story-proposal/v1", ... }` 封套。
- 提案紀錄的 JSON Schema 在 `references/data/proposal.schema.json`（`$id: story-proposal/v1`，`additionalProperties: false`）。
