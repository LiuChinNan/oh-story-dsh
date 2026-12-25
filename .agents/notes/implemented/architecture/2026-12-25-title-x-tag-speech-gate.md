# Agent Note: Title x-tag 化、X007 三選一與語體投影

Status: implemented

接續 [`2026-12-25-culture-diction-speech.md`](2026-12-25-culture-diction-speech.md)：X007 從「每條 edge 必寫 speech／speech_exempt」反轉為三選一可解析，並完成該文留下的 `speech_gap`／`group_talk` 投影，故開新筆記而不改舊 Decision。

## Problem

`Faction.Title` 仍以派系內嵌 slug `id`／`level`／`scope` 存在，與「任何 title（職稱／虛構／宗教）都是 x-tag 實體、帶全域有序 tier 與 default 敬格／平格」衝突；X007 要求每條 edge 手寫 `speech`，使標題預設無法成為驗證底線，也沒有唯讀、場過濾、不輸出 id／slug／原始數字的 writer 投影。

## Decision

1. 所有 title 都是 `settings/titles/<slug>.json`（`settings-title`，`kind: title`）的 x-tag `Title`，帶 `tier`、`default_register`（`keigo`→敬格／`plain`→平格）、`permits_endearment`，方向＝別人對持有者，一人多頭銜取最高 tier；`Faction.Title`、`Faction.titles`、`Faction.hierarchy` 全數移除，不留相容層。持有者路徑為角色 `sections.title_ids`、`FactionRoleEntry.title_id` 與 `tracking/religions` 的 `offices`。
2. X007（`book-lint-rules-x.js` 的 `checkSpeechGate`）改三選一：非空 `speech`／非空 `speech_exempt`／可解析 title default；前兩者互斥，`speech` 覆寫 default，指向不存在的 title default 仍報錯。`resolveTitleDefault` 回傳 `{ best, unresolved }`，`best` 帶 `tier`、`default_register`、`permits_endearment`。
3. `speech-projection.js` 仿 `faith-projection.js`：唯讀純函式、場過濾、`distinct(lines)`、不寫碟，guide word 一律 schema JSON 路徑、不輸出 x-tag／slug／enum／`score`／`titleDelta`／百分比／tier 整數。公式 `titleDelta * (sameDiction ? 0.5 : 1.0) + attitudeAdj + intimacyAdj` → 五個命名分級（微差／可感／分明／決絕／決裂，CK3 1/2.5/5/10/15 僅校準）；依 `intimacy_relief_at`／`intimacy_endearment_at` 門檻、`Speech.Turn.at_chapter ≤ 本章`、`group_bend` 命名分級投影；≤6 對／≤900 字，超標只留 stance 對與已登記 turn。`tracking-query.js context()` 增 `{ label: '語體與格差', value: projectSpeechRegister(project, state) }`。
4. `Faction.Title.grants_traits` 併入 `Title.grants_traits`（`demands` 已在 `Title`），`level`／`scope` 不移植、由全域 `tier` 取代；`title-rank.js`、`person-state.js`、`catalog-validation.js`、`story-sim.js`、兩份 demo fixture、四份測試與 `field-glossary.json`／`schema-modules.json`／`docs` 直接改寫。

## Alternatives considered

- 保留 `Faction.Title` 另加 `Title.Document` 平行系統（否決）：同一概念兩套 owner、兩套位階，違反身分先於語意，長篇必漂移。
- `grants_traits`／`demands` 留在派系 catalog，只搬 `tier`／`default_register`（否決）：`effectiveTraits` 仍須回查派系內嵌職位，等於半套相容層；併入 `Title` 讓職位授予隨 x-tag 走，代價是派系目錄不再自帶職位階梯。

## Consequences

`field-glossary.json` 增 `Title.*` 與 `grants_traits`，`docs/reference/kinds.md` 121 → 122；`docs/reference/schema-name-collisions.md` 仍記 2026-12-23 的舊 group 數，留製作人裁定。止損線：本 ADR 不超過 31 行；若調整項推不動，退回 title default＋手寫格差敘述，不新增平行欄位。

## Verification

- RED：`git archive HEAD` 暫存樹跑 `node --test scripts/tests/speech-projection.test.mjs` → exit 1，13 fail／0 pass（`projectSpeechRegister is not a function` ×11）。
- GREEN：`node --test scripts/tests/speech-projection.test.mjs` → exit 0，13 pass；`node --test` 六份受影響測試（含 `book-lint-speech-gate-title-default.test.mjs` 8 案例、`book-lint-speech-gate.test.mjs` 12 案例）→ 197 pass／0 fail；`naming-identity-gate.test.mjs` → 15 pass／0 fail；`ael lock` delta 僅一條（`naming-identity-gate.test.mjs` verifier hash）。
