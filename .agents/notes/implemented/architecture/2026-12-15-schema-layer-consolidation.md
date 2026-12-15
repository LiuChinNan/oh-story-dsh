# Agent Note: Schema 層收斂：全域純量、共用條目、x-tag 身分與公式效果

Status: Implemented

## Problem

製作人要求「review all and refactor ALL schema layer」，理由是 schema 太泛、浪費 JSON token、心智模型太大，而且這是一個小說產生器，不是遊戲模擬器。實際量測 `shared/references/data/core.schema.json`：4275 行、約 142 KB，其中 34.4% 是說明文字；`since_chapter` 重複 13 次、`awareness` 14 次、`visibility` 13 次，同一個概念的說明在多個條目各寫一遍。

更嚴重的是同一個概念有多份定義且界線互相矛盾：身高在 `PersonState.appearance` 是 100..250，在 `CharacterBodyProfile` 只有最小值 1；年齡在 `PersonState` 是 0..200，在 `CharacterIdentity` 沒有上限。角色設定與個人狀態各有一套外貌欄位。

身分也混用：`XTagId` 存在，但 `character_slug`、`target_character`、`species`、`profile` 等欄位有的指 slug、有的指 id，讀者無法從名字判斷。成人資料的 `adult_only` 同時出現在書級與角色級，硬界線分散。

最後，技能與事件沒有辦法宣告「把罩杯 B 往上兩級到 D」或「魅力加到 1000」，也沒有帶機率的隨機效果、派系職位與格差、或套用前的預覽。

## Decision

命名與身分：

- 實體（角色、派閥、場景、道具、文件、章節）的 `id` 是 x-tag；詞彙（特質、技能、慾望、親密 profile、事件模板）的 `id` 是 slug。
- 欄位名自己說明身分：`*_id` 一律指向實體 x-tag，`*_slug` 一律指向詞彙 slug，裸 `id` 是物件自身的身分。
- x-tag 種子是「完整 JSON key path + `$slug`」，取 MD5 前 16 位小寫十六進位，同書撞號換種子重鑄，鑄後不再改。這是沿用工作區術語總錄 4.3 的 id-md5 紀律，只是把種子固定成可重現的形式。
- 概念命名優先序：戲劇編劇學 > R-18 日式小說 > CK3。CK3 只作鍵名參考。
- 屬性鍵改成一般語意 `social`、`combat`、`craft`、`insight`、`lore`、`body`，並開放任意具名屬性，沒有上限（魅力可以是 1000）。

形狀：

- `core.schema.json` 新增具名純量：`Age`、`ChapterNumber`、`ChapterMark`、`Percent`、`Severity`、`Attitude`、`HeightCm`、`BodyCm`、`Month`、`MonthDay`。所有 schema 引用同一份，不再各自寫界線。
- 條目的共同欄位收成 `Period`（`since_chapter`、`until_chapter`、`note`）與 `Known`（`awareness`、`visibility`），用 `allOf` 組合，外層用 `unevaluatedProperties: false` 關閉。驗證器本來就支援 `unevaluatedProperties`。
- `field-glossary.json` 是說明的唯一來源；移除 `en`，schema 只寫中文。`annotate-oh-story-schemas.mjs` 與 `audit-schema-naming.mjs` 同步改成讀 `zh`。
- 成人門檻留在書級：`adult_profile` 只有一個 `adult_only` 與 `limits`；角色 `adult` 只管身體、敏感度、線索與 profile 參照。三圍從一般外貌移到成人身體，未滿 18 歲在結構上就沒有地方放。
- `Dramatic` 是共用物件：`want`、`need`、`obstacle`、`stakes`、`secret`、`wound`。角色 profile 是初值，`tracking/personal` 的狀態逐欄位覆蓋。

新能力：

- `scales.json` 是尺度 catalog；`Scale` 有 `id`、`target` 與有序 `values`。效果鍵 `step:<scale>` 沿尺度移動並在兩端夾住。
- `EffectValue` 是整數或 `ChancedEffect`：`{amount, chance, min, max, op}`。`chance` 是 0..100，`min`／`max` 是隨機幅度，`op` 是 `add` 或 `set`。隨機由卷綱 `seed` 決定，重跑結果相同。
- 派系的 `titles` 有 `level` 與 `scope`（`global`／`faction`），`hierarchy` 是派系優先順序。`personRank` 算出全域位階、派系內位階與反轉方向（內高外低／外高內低）。
- `preview` 命令重播變更但不寫檔，逐欄位輸出 `↑`／`↓` 與格差移動；`plan brief` 帶入格差當提示。

## Alternatives considered

- 保留 `additionalProperties: false` 並繼續複製共同欄位：token 省不下來，而且每次改界線要改十幾處。
- 只保留英文說明：製作人選了中文。
- 保留 CK3 六項能力名：與命名優先序衝突，且 abilities 只是提示。
- 每份成人物件各自帶 `adult_only`：門檻會有多個真相來源。
- 混合命名空間用單一 `id` 加聯集型別：讀者與驗證器都無法從名字判斷。

## Consequences

- 這是破壞性變更。目前沒有以 JSON 儲存的書；Markdown 到 JSON 的遷移工具保留，目標是最新版本。
- 已完成：具名純量、`Period`／`Known` 組合、中文說明、成人門檻集中、屬性語意化、尺度與公式效果、派系職位與格差、`preview`，以及 core 的身分欄位改名（`trait_slug`、`target_slug`、`target_character_slug`、`event_slug`、`option_slug`、`cast_slugs`、`employer_slug`、`contested_by_slugs`、`species_slug`、`profile_slug`、`intimacy_profile_slug`、`entry_slug`）。
- 過渡規則：catalog 內的實體 id 還是 slug，所以指向它們的欄位暫用 `_slug`；catalog 轉成 x-tag 後再改成 `_id`。`Target.id` 接受兩者，由 `kind` 決定。
- 尚未完成，屬下一批：把 catalog 實體 id 轉成 x-tag，以及其餘同名異義欄位（`entries`、`action`、`state`、`source`、`adult`）的逐一改名。
- `sections` 保留（2026-12-15 製作人裁定）：只用在會輸出 Markdown 的文件。section 名稱是 schema 的階層鍵，鍵放在 section 之下，讓 Markdown 輸出維持同樣的段落層級。`PersonState`、`VolumePlan` 這類機器帳本不用 sectioning，鍵維持在頂層，並把提示詞最需要的鍵排前面。先前「拆掉 sections」的提案不再執行。
- `resource` 已移除（2026-12-15）：動態特質、效果鍵、成本與授予事實都不再有它。金額改用 `claim` 或作者筆記，不再記帳。
- `pnpm verify` 現在會通過；先前 `Reveal` 同名異形與 glossary 未使用欄位兩個失敗已一併修掉。

## Verification

```bash
node scripts/check-oh-story-schemas.mjs packages/knowledge/oh-story
node scripts/annotate-oh-story-schemas.mjs --check
pnpm test:json-schema
pnpm test:schemas
pnpm test:schema-consistency
pnpm test:story-sim
pnpm test:adult-template
pnpm test:adult-contract
pnpm verify
```
