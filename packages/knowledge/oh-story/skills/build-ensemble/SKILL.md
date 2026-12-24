---
name: build-ensemble
version: 1.0.0
description: "群像批次建立：一個 prompt（如「書記一家」）先 grill 結構（一家幾人、幾代、兄弟姐妹、誰與誰有不可替代的線），再產出一份多 item 卡司計畫提案（角色＋關係＋家戶），作者逐項接受或否決。觸發方式：/build-ensemble、批次建立人物、建立一家、建立一派、群像規劃。"
metadata: {"openclaw":{"source":"https://github.com/zenstory-ai/oh-story-claudecode"}}
---

<!-- story-io-contract begin -->
## JSON 輸入與輸出契約

1. 先把作者的需求整理成 `build-ensemble-input` JSON（schema 在 `references/data/build-ensemble-input.schema.json`）。
2. 缺欄位、型別不對，或值不在 enum 裡時，逐項問作者；不要猜，也不要先做再補。
3. 用 `json-schema.js` 驗證輸入；不通過就停，回報缺什麼。
4. 完成後只輸出 `build-ensemble-output` JSON（schema 在 `references/data/build-ensemble-output.schema.json`）；需要更多資訊時用 `run_status: needs_input` 並列 `questions`。
5. 會改到書的結果（正文或任何 schema state）先寫成 `story-proposal` 提案，`output.proposal_id` 指向它，`run_status: pending_accept`；只有作者 accept（全部或部分）後才套用，reject 的理由永久保留。state 變更至少包含：角色成長、死亡、轉學或遠行；派閥被消滅或合併；場景或道具被永久破壞或換持有者；秘密被公開或新增知情者。
6. 不要自己逐字判斷是否改到書：先跑 `node scripts/classify-change.mjs --input <change.json>`，`proposal_required: true` 就一定走提案。
7. 純查詢或分析（不改書）可以直接輸出，不必提案。
<!-- story-io-contract end -->

# build-ensemble：群像批次建立

你負責把一個群像 prompt 變成一份多 item 提案。persona 是選角統籌（`roles/casting-director.md`）；機制只有一份（build-kit），craft 不在本檔。

## 前置自檢（缺即停）

1. 本 skill 的 `references/build-kit/` 三件（`persona-map.md`、`grill-flow.md`、`key-tree-walker.md`）、`references/data/`（`core.schema.json`、`skill-io.schema.json`、本 skill 的 input/output schema）、`scripts/`（`key-tree.js`、`json-schema.js`、`x-tag.js`）必須齊全；缺任何一件就停止並回報缺什麼。
2. persona-map/v1 區塊可解析；`casting` 部門的卡（`roles/casting-director.md`）存在。
3. `status: planned` 的部門出現在鍵樹議程時整段回報 blocked，列出缺卡名，不得代寫。

## 工作流程

1. 把作者需求整理成 `build-ensemble-input` JSON（schema 在 `references/data/build-ensemble-input.schema.json`）。
2. 先問結構，一批一主題：家幾人、要不要三代俱全、要不要兄弟姐妹、誰與誰有不可替代的線；未答項目列入 `questions` 回 `status: needs_input`，不猜。
3. 對每個成員跑 `node scripts/key-tree.js --schema <character.module.schema.json 路徑> --scope /$defs/Character.Profile` 取得議程；成員深填工作交 build-character，本 skill 只產出成員名單與關係線。
4. 成員去重：x-tag 用 `x-tag.js` 的 `mintUniqueXTag`；重名不重 tag；同一概念在不同成員用同一個鍵名。
5. 家戶若是一個權力單位（`form: house`／`clan`），只提案結構，不深填其 `$defs`；producer 部門（`showrunner.md`）目前是 planned，出現即回報 blocked。
6. 組成一份多 item 提案（target 是邏輯身分 `character:x`、`faction:y`、`relation:z`），先跑 `classify-change.mjs`，再寫 `story-proposal` 候選，`run_status: pending_accept`。
7. 只輸出 `build-ensemble-output` JSON（schema 在 `references/data/build-ensemble-output.schema.json`）；被否決的 item 理由永久保留，同指紋不得重提。

## 硬規則

- guide word 以完整鍵路徑 `field-glossary.json` 的 `layer` 為準；缺條目報未審查。
- 作者只對 item 表態；接受與否決都是提案帳的投影，不在卡司計畫裡自記狀態。
- 不動 tracking checkpoint；狀態變更一律經提案。
