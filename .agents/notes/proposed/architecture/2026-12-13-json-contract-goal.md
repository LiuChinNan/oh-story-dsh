# Goal Document: JSON 設定契約的收尾

## Go / No-Go

- **Judgment**: Go
- **Reason**: 命名契約、kind schema、遷移工具與審計都已落地；剩下的六個 undecided 段落已有欄位設計與來源，可以逐項實作。唯一需要作者提供的是內容本身，不是技術阻礙。

## Target Outcome

每份書內產物都有 schema 合法的 JSON 文件；每個宣告段落都能從 Markdown 結構化，或被明確標為 undecided 並附理由；沒有命名例外；Markdown 原檔只作只讀遺產。R-18 日式小說模板有獨立的成年門檻與欄位。

## Goal Definition

- **Type**: technical
- **Boundary**: 只改書內 JSON 產物、schema、遷移／結構化工具與文件。不改 novel-studio 版面、不新增專屬 UI、不刪除任何 Markdown 原檔。
- **Non-goals**:
  - 不把正文改成 JSON。
  - 不重寫作者的散文。
  - 不刪 `.md` 遺產。
  - 不引入 novel-studio 的目錄或流程身分。
- **Deferred work**:
  - 把 `_tracking-state.json` 的內容搬進 `tracking-*` 檔案（第二階段）。
  - 自動量測整本書的句長中位數。
- **Verification rule**: 以下三項同時通過才算完成：`node scripts/check-oh-story-schemas.mjs packages/knowledge/oh-story` 退出 0；`migration_audit` 對 demo 書回 `missing 0`、`unstructured 0`、`unresolved 0`、`body_unaccounted 0`；`pnpm verify` 退出 0。
- **Evidence source**: command、test、artifact。
- **Pass criteria**: 三項命令全過，且所有 undecided 段落都有非空理由。
- **Confidence note**: 審計只證明結構覆蓋；內容是否正確由 schema 驗證與人工抽樣補足。
- **Judgment owner**: `pnpm verify` 與 migration audit 的輸出。

## Current State

- 19 個 Oh Story skill；`story-proposal`、`story-bible` 已存在。
- 所有 kind 都有 schema；schema lint 沒有命名例外。
- Demo 書 42 份 Markdown 產物都有 JSON 兄弟；所有 JSON body 已清空。
- `story-sim` 已改 snake_case，`$` bridge 已改 `md_`。
- 六個段落仍是 undecided：character identity／dramaturgy／relations／arc、world laws、premise benchmarks、prose-style rhythm。
  - 2026-12-15 重查：這六個段落現在都已在 schema 有欄位（character 的在 core `CharacterDocument`；world `laws`、premise `benchmarks`、prose-style `rhythm` 在各自 kind schema），`bible.js` 也有對應的抽取與關係 id 檢查。下面 Phases 的未勾選 Todos 是舊記錄；Phase 1 與 Phase 2 的 Surface 已存在。仍缺的是 `adult_scene` schema。
- 已知風險：重疊 schema 會製造錯誤資料；日文顯示名與英文 id 會漂移。

## Assumptions and Open Decisions

| Item | Status | Impact | Owner / Next step |
|---|---|---|---|
| `character.relations` 只存 edge id | assumed | 決定關係是否單一真相 | 實作時確認 `relationship-map` 可查 |
| `rhythm` 數值由正文量測 | assumed | 避免作者亂猜 | 先做 `dash_per_1k` 的字面解析 |
| R-18 欄位是否進通用 kind | confirmed | 已用 optional `adult` 加成年門檻 | 保持 optional |
| `identity.role` 的來源 | unresolved | 可能永遠 undecided | 有可靠來源才填 |

## Progress Management

- **Update rule**: 每個 nested todo 的 proof 通過就勾選；phase 只在 exit proof 通過後勾選。
- **Reprioritization rule**: 每次 phase 完成後重看優先序；可先做的抽取項先做。
- **Phase checklist**:
  - [x] Phase 1: 可抽取欄位
    - [x] `premise.benchmarks` 空陣列
    - [x] `prose-style.rhythm.dash_per_1k`
    - [x] `world.laws` 從概念檔
  - [x] Phase 2: 作者撰寫欄位
    - [x] `character.dramaturgy`
    - [x] `character.arc`
    - [x] `character.relations` 存 edge id
  - [ ] Phase 3: R-18 模板
    - [x] `adult_profile`
    - [x] `character.adult` 的 body／experience／fetish／sensitivity
    - [ ] `adult_scene` schema
  - [x] Phase 4: 文件與審計
    - [x] DATA-CONTRACT 參考
    - [x] migration_audit 全綠
  - [x] Phase 5: Schema 欄位說明與 enum
    - [x] glossary 覆蓋所有 property 名
    - [x] annotator 套用到全部 `*.schema.json`
    - [x] L008 lint 規則

## Phases

### Phase 1: 可抽取欄位

- **Purpose**: 先把不需要作者判斷的欄位填滿，證明抽取路徑。
- **Entry condition**: 現有 schema 與 mapping 通過 lint。
- **Phase rules**:
  - 只改 schema、mapping、structurer 與測試。
  - 每個新欄位都要有 schema 驗證。
  - 不覆蓋已有 JSON；用 `--force` 才重建。
- **Todos**:
  - [ ] `premise.benchmarks` 空陣列
    - **Surface**: schema、mapping、structurer、test
    - **Proof**: `pnpm test:bible`；`benchmarks` 是 `[]`
    - **Depends on**: none
  - [ ] `prose-style.rhythm.dash_per_1k`
    - **Surface**: schema、mapping、structurer、test
    - **Proof**: `每千字不超過 0.5 處` → `dash_per_1k: 0.5`
    - **Depends on**: none
  - [ ] `world.laws` 從概念檔
    - **Surface**: schema、mapping、structurer、test
    - **Proof**: `生效`／`失效`／`效果` 進 `laws[]`；空規則不寫空陣列
    - **Depends on**: none
- **Exit proof**: 三項測試通過，demo 書重建後仍 0 unstructured。
- **Stop condition**: 需要作者判斷的欄位出現時停。

### Phase 2: 作者撰寫欄位

- **Purpose**: 讓角色卡能表達 identity／dramaturgy／relations／arc，而不只是 notes。
- **Entry condition**: Phase 1 完成。
- **Phase rules**:
  - `relations` 只存 edge id。
  - 沒有可靠來源就標 undecided，不硬填。
- **Todos**:
  - [ ] `character.dramaturgy` 的 want／need／obstacle／stakes／secret／wound／turn／means／cost
    - **Proof**: schema 驗證；一份暫存角色文件 round-trip
  - [ ] `character.arc` 的 beat／chapter／change
    - **Proof**: 同上
  - [ ] `character.relations` 存 edge id
    - **Proof**: 與 `relationship-map` 交叉查詢一致
- **Exit proof**: 三份暫存文件通過；demo undecided 清單縮短。
- **Stop condition**: 若欄位需要作者內容才能填，標 undecided 並停。

### Phase 3: R-18 模板

- **Purpose**: 讓成人設定有獨立、可驗證的欄位。
- **Entry condition**: Phase 2 完成，或作者要求先做。
- **Phase rules**:
  - 所有親密角色年齡 >= 18；schema 與 `story-bible check` 雙重把關。
  - 成人內容只在 optional 段落，不進必填欄位。
  - 不複製任何作品內容。
- **Todos**:
  - [ ] `adult_profile`（rating、audience、warnings、consent_model、language、age_gate）
    - **Proof**: schema 驗證
  - [ ] `character.adult` 的 `body`、`experience`、`fetish`、`sensitivity`
    - **Proof**: 17 歲被擋、20 歲通過
  - [ ] `adult_scene` schema
    - **Proof**: 暫存書 round-trip
- **Exit proof**: 成人模板 schema 通過 lint；年齡門檻測試全過。
- **Stop condition**: 需要作者決定尺度時停。

### Phase 4: 文件與審計

- **Purpose**: 讓下一個 session 不必重新推導。
- **Entry condition**: Phase 1–3 的 schema 穩定。
- **Phase rules**:
  - 先更新決策筆記與 schema，再寫文件。
  - 文件與程式不一致時以 schema 為準。
- **Todos**:
  - [ ] `docs/DATA-CONTRACT.md` 或 README 的資料契約節
    - **Proof**：文件審計通過
  - [ ] `migration_audit` 全綠
    - **Proof**：`missing 0  unstructured 0  unresolved 0  body_unaccounted 0`
- **Exit proof**: 三項命令全過。
- **Stop condition**: 文件與 schema 衝突時停。

### Phase 5: Schema 欄位說明與 enum

- **Purpose**: 每個 property 都有中英文 `description`；已知封閉值給出代表性 `enum`。
- **Entry condition**: Phase 1–4 的 schema 穩定。
- **Phase rules**:
  - 說明格式是「中文 / English」，寫在 property 的 `description`。
  - 只對封閉值加 enum；自由文字不加，也不假造值集。
  - 詞彙表是單一來源：`shared/references/data/field-glossary.json`。
  - L008：property 缺 `description` 即失敗。
- **Todos**:
  - [x] glossary 覆蓋所有 property 名
  - [x] annotator 套用到全部 `*.schema.json`
  - [x] L008 lint 規則
- **Exit proof**: schema lint 沒有 L008；`pnpm verify` 通過。
- **Stop condition**: 名稱有歧義、需要作者決定語意時。

## Dry-Run Findings

- `rhythm.sentence_median` 與 `paragraph_max` 需要量測正文，不是這份 goal 的必要條件；先做 `dash_per_1k`。
- `world.laws` 的概念檔可能沒有內容；空規則不寫空陣列。
- `character.relations` 存 id 需要 `relationship-map` 有穩定的 edge id；先確認再改。
- R-18 模板會新增 kind；先做 schema，不急著接 UI。

## Final Validation

```text
node scripts/check-oh-story-schemas.mjs packages/knowledge/oh-story
node migration_audit.js --book <demo book>    # missing 0, unstructured 0, unresolved 0, body_unaccounted 0
pnpm verify
```

## First Execution Step

Phase 1 的第一項：在 `premise` structurer 中，當來源說「無外部對標」時寫入 `benchmarks: []`，並補一個測試。
