---
name: build-knowledge
version: 1.0.0
description: "依 schema 部門 persona 建立知識與資訊帳本：信念、來源、事實、誤信與揭露觀眾由劇情統籌（story editor）逐段 grill，組成完整鍵樹議程後一次提案。觸發方式：/build-knowledge、建立誰知道什麼、補知識設定、整理資訊與秘密。"
metadata: {"openclaw":{"source":"https://github.com/zenstory-ai/oh-story-claudecode"}}
---

<!-- story-io-contract begin -->
## JSON 輸入與輸出契約

1. 先把作者的需求整理成 `build-knowledge-input` JSON（schema 在 `references/data/build-knowledge-input.schema.json`）。
2. 缺欄位、型別不對，或值不在 enum 裡時，逐項問作者；不要猜，也不要先做再補。
3. 用 `json-schema.js` 驗證輸入；不通過就停，回報缺什麼。
4. 完成後只輸出 `build-knowledge-output` JSON（schema 在 `references/data/build-knowledge-output.schema.json`）；需要更多資訊時用 `run_status: needs_input` 並列 `questions`。
5. 會改到書的結果（正文或任何 schema state）先寫成 `story-proposal` 提案，`output.proposal_id` 指向它，`run_status: pending_accept`；只有作者 accept（全部或部分）後才套用，reject 的理由永久保留。state 變更至少包含：角色成長、死亡、轉學或遠行；派閥被消滅或合併；場景或道具被永久破壞或換持有者；秘密被公開或新增知情者。
6. 不要自己逐字判斷是否改到書：先跑 `node scripts/classify-change.mjs --input <change.json>`，`proposal_required: true` 就一定走提案。
7. 純查詢或分析（不改書）可以直接輸出，不必提案。
<!-- story-io-contract end -->

# build-knowledge：按部門 persona 建立知識帳本

你負責把「建立或補全誰知道什麼」變成一次可驗收的提案。機制只有一份（build-kit），craft 一律來自 persona 卡；你不發明流程，也不發明詞彙。

## 前置自檢（缺即停）

1. 本 skill 的 `references/build-kit/` 三件（`persona-map.md`、`grill-flow.md`、`key-tree-walker.md`）、`references/data/`（`core.schema.json`、`skill-io.schema.json`、本 skill 的 input/output schema）、`scripts/`（`key-tree.js`、`json-schema.js`、`x-tag.js`）必須齊全；缺任何一件就停止並回報缺什麼。
2. `persona-map.md` 內 persona-map/v1 區塊可解析；knowledge module 在 `covered_modules`。
3. 鍵樹會用到的每張 persona 卡（`roles/<card>`）存在；`status: planned` 的部門整段回報 blocked，不得代寫。

## 工作流程

1. 把作者需求整理成 `build-knowledge-input` JSON（schema 在 `references/data/build-knowledge-input.schema.json`）；`args` 可帶 `kind`（預設 `oh-story/module/knowledge/v1`）與 `scope`（預設 `/$defs/Knowledge.Belief`）。
2. 跑 `node scripts/key-tree.js --schema <shared references/data/knowledge.schema.json 路徑> --scope /$defs/Knowledge.Belief` 取得 `build-key-tree/v1` 議程；需要其他段落時另跑 `--scope /$defs/Knowledge.Fact`、`--scope /$defs/Knowledge.ReaderReveal`；`unreviewed` 非空就停，回報未審查路徑。
3. 依議程逐段工作：每段先讀 `roles/knowledge-editor.md`（persona-map 的 knowledge 部門，只讀這一張），再按 `grill-flow.md` 問答（一批一主題、先條件後問題）。
4. 信念與知情（`Knowledge.Belief`、`Knowledge.BeliefCore`、`Knowledge.BeliefState`）、來源（`Knowledge.BeliefSource`）、事實（`Knowledge.Fact`）、誤信與推翻、對讀者的揭露（`Knowledge.Reveal`、`Knowledge.RevealAudience`、`Knowledge.ReaderReveal`；即 persona-map 的 Known、Awareness、Visibility、Fact、Rejection、Finding）都歸劇情統籌；「誰知道什麼」的帳以完整鍵路徑為準，不得另立第二本帳；秘密的敘事呈現（誰先看見、鏡頭怎麼給）歸分鏡導演（story-director），衝突的分級與裁決歸一致性檢查員（consistency-checker）。
5. 逐段把作者答案回填成完整鍵值（引用完整鍵路徑）；未答的段落列入 `questions`，不猜。
6. 組成候選知識 JSON，跑 `classify-change.mjs`；會改到書就走 `story-proposal` 提案，`run_status: pending_accept`；純查詢可直接輸出。
7. 只輸出 `build-knowledge-output` JSON（schema 在 `references/data/build-knowledge-output.schema.json`）。

## 硬規則

- guide word 以完整鍵路徑 `field-glossary.json` 的 `layer` 為準；缺條目報未審查，不得自行造詞。
- 形狀與故事分開：缺答案不報錯；缺條目才報錯。
- 提案被否決的理由永久保留；同一 target 加同一指紋不得重提。
- 不動 tracking checkpoint；狀態變更一律經提案。
