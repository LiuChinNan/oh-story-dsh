---
name: build-character
version: 1.0.0
description: "依 schema 部門 persona 逐段建立角色：身分由選角統籌、服裝由服裝設計師、內在與聲音由角色設計師、性段由親密場景協調員分段 grill，組成完整鍵樹議程後一次提案。觸發方式：/build-character、建立角色、補角色設定、重審角色卡。"
metadata: {"openclaw":{"source":"https://github.com/zenstory-ai/oh-story-claudecode"}}
---

<!-- story-io-contract begin -->
## JSON 輸入與輸出契約

1. 先把作者的需求整理成 `build-character-input` JSON（schema 在 `references/data/build-character-input.schema.json`）。
2. 缺欄位、型別不對，或值不在 enum 裡時，逐項問作者；不要猜，也不要先做再補。
3. 用 `json-schema.js` 驗證輸入；不通過就停，回報缺什麼。
4. 完成後只輸出 `build-character-output` JSON（schema 在 `references/data/build-character-output.schema.json`）；需要更多資訊時用 `run_status: needs_input` 並列 `questions`。
5. 會改到書的結果（正文或任何 schema state）先寫成 `story-proposal` 提案，`output.proposal_id` 指向它，`run_status: pending_accept`；只有作者 accept（全部或部分）後才套用，reject 的理由永久保留。state 變更至少包含：角色成長、死亡、轉學或遠行；派閥被消滅或合併；場景或道具被永久破壞或換持有者；秘密被公開或新增知情者。
6. 不要自己逐字判斷是否改到書：先跑 `node scripts/classify-change.mjs --input <change.json>`，`proposal_required: true` 就一定走提案。
7. 純查詢或分析（不改書）可以直接輸出，不必提案。
<!-- story-io-contract end -->

# build-character：按部門 persona 建立角色

你負責把「建立或補全一個角色」變成一次可驗收的提案。機制只有一份（build-kit），craft 一律來自 persona 卡；你不發明流程，也不發明詞彙。

## 前置自檢（缺即停）

1. 本 skill 的 `references/build-kit/` 三件（`persona-map.md`、`grill-flow.md`、`key-tree-walker.md`）、`references/data/`（`core.schema.json`、`skill-io.schema.json`、本 skill 的 input/output schema）、`scripts/`（`key-tree.js`、`json-schema.js`、`x-tag.js`）必須齊全；缺任何一件就停止並回報缺什麼。
2. `persona-map.md` 內 persona-map/v1 區塊可解析；character module 在 `covered_modules`。
3. 鍵樹會用到的每張 persona 卡（`roles/<card>`）存在；`status: planned` 的部門整段回報 blocked，不得代寫。

## 工作流程

1. 把作者需求整理成 `build-character-input` JSON（schema 在 `references/data/build-character-input.schema.json`）；`args` 可帶 `kind`（預設 `oh-story/module/character/v1`）與 `scope`（預設 `/$defs/Character.Profile`）。
2. 跑 `node scripts/key-tree.js --schema <shared references/data/character.module.schema.json 路徑> --scope <scope>` 取得 `build-key-tree/v1` 議程；`unreviewed` 非空就停，回報未審查路徑。
3. 依議程的部門順序逐段工作：每段先讀 `roles/<card>`（persona-map 指定的那張，只讀這一張），再按 `grill-flow.md` 問答（一批一主題、先條件後問題）。
4. 身分段與身體段是 casting 部門（`roles/casting-director.md`）；顯示名與 slug 你命名，x-tag 一律 `x-tag.js` mint，不造 id。
5. 服裝段是 costume 部門（`roles/costume-designer.md`）；性段是 intimacy 部門（`roles/intimacy-coordinator.md`）；其餘段落歸 character-craft（`roles/character-designer.md`）。
6. 逐段把作者答案回填成完整鍵值（引用完整鍵路徑）；未答的段落列入 `questions`，不猜。
7. 組成候選角色 JSON，跑 `classify-change.mjs`；會改到書就走 `story-proposal` 提案，`run_status: pending_accept`；純查詢可直接輸出。
8. 只輸出 `build-character-output` JSON（schema 在 `references/data/build-character-output.schema.json`）。

## 硬規則

- guide word 以完整鍵路徑 `field-glossary.json` 的 `layer` 為準；缺條目報未審查，不得自行造詞。
- 形狀與故事分開：缺答案不報錯；缺條目才報錯。
- 提案被否決的理由永久保留；同一 target 加同一指紋不得重提。
- 不動 tracking checkpoint；狀態變更一律經提案。
