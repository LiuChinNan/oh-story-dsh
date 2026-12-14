# Agent Note: x-tag 身分只用一種定義

Status: Implemented

## Problem

x-tag id 是跨檔引用的共同鍵，但它的定義散在各處：`concept.schema.json` 有本地 `XTag`，`chronicle.schema.json` 的 `concept_id` 只驗非空字串，`settings-compile.js` 與 `adult.js` 各自寫了一次 16 位十六進位正則。同一個概念有三種名字與四份實作，改一條規則就要追四個地方。製作人要求「所有 schema 命名對齊 x-tag id」，但把所有欄位改名成 `x_tag_id` 會把身分機制塞進每個名字，也與 `AGENTS.md` 的 snake_case 契約及 catalog 的可讀 slug 衝突。

## Decision

只統一「身分」這一層，不改一般欄位名。

- `core.schema.json` 新增 `$defs.XTagId`：16 位小寫十六進位，是 x-tag 身分的唯一定義。
- `chronicle.schema.json` 的 `concept_id` 改為 `$ref` 到 `oh-story/core/v1#/$defs/XTagId`；`settings-compile.js` 的 `SCHEMA_REFS` 同時註冊 core schema。
- `concept.schema.json` 的本地定義由 `XTag` 改名為 `XTagId`，圖案與 core 相同（該 skill 沒有 core schema 可參照）。
- 新增共用腳本 `shared/scripts/x-tag.js`（`XTAG_PATTERN`、`XTAG_RE`、`isXTagId`），登記給 `story-bible` 與 `story-long-write`；`adult.js` 與 `settings-compile.js` 改用它，不再各自持有正則。
- 多型引用維持 `{kind, id}`；`id` 是目標自己的 id，跨檔身分需要時就是 x-tag id。這條寫進 `docs/DATA-CONTRACT.md`。

## Alternatives considered

- 把所有 `id` 欄位改名 `x_tag_id`：79 個 property 受影響，多數是 catalog slug、場景、派閥，不是 x-tag；會破壞所有讀取端，且需要一份不存在的 slug → x-tag 對照表。
- 讓每個 catalog 實體都有 `x_tag`：需要穩定的 id 生成與全書遷移，成本遠高於收益；catalog id 已經唯一且有驗證。
- 保留四份正則：短期沒事，但下一次改動必定漂移；已有 `concept_id` 只驗非空字串的例子。

## Consequences

- x-tag 的格式只有一個 schema 定義與一個腳本定義；schema 之間仍可能各自宣告本地 `XTagId`（沒有 core 可參照時），由一致性測試鎖住圖案相同。
- `chronicle.concept_id` 從「任意非空字串」收緊為 16 位十六進位；合法資料不受影響，形狀錯誤的資料現在會失敗。
- 一般欄位名不變，catalog slug 照舊；「引用一律用 x-tag」只在真正需要跨檔身分的地方成立。

## Verification

- `scripts/tests/schema-consistency.test.mjs`：所有名為 `XTag*` 的 `$defs` 圖案都與 `x-tag.js` 相同；chronicle 的 `concept_id` 指向 core 的 `XTagId`；每個描述含 x-tag 的 property 都 `$ref` 到 `XTagId`（唯一例外是「路徑或 x-tag id」的聯合欄位，明列在測試裡）；`isXTagId` 接受合法值並拒絕大寫與過短值。
- `pnpm test:schema-consistency`、`pnpm test:settings-compile`、`pnpm test:adult-contract`、`pnpm test:bible`、`pnpm test:story-sim` 全過。
- `pnpm verify`：退出 0。
