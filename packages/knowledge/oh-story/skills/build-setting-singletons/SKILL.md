---
name: build-setting-singletons
version: 1.0.0
description: "依 schema 部門 persona 建立書級單例：前提（Premise：受眾、分級、方向、賣點、基準、成人檔案）由故事架構師（story architect）逐段 grill，組成完整鍵樹議程後一次提案。觸發方式：/build-setting-singletons、建立前提、建立書級設定、補成人分級、整理定位。"
metadata: {"openclaw":{"source":"https://github.com/zenstory-ai/oh-story-claudecode"}}
---

<!-- story-io-contract begin -->
## JSON 輸入與輸出契約

1. 先把作者的需求整理成 `build-setting-singletons-input` JSON（schema 在 `references/data/build-setting-singletons-input.schema.json`）。
2. 缺欄位、型別不對，或值不在 enum 裡時，逐項問作者；不要猜，也不要先做再補。
3. 用 `json-schema.js` 驗證輸入；不通過就停，回報缺什麼。
4. 完成後只輸出 `build-setting-singletons-output` JSON（schema 在 `references/data/build-setting-singletons-output.schema.json`）；需要更多資訊時用 `run_status: needs_input` 並列 `questions`。
5. 會改到書的結果（正文或任何 schema state）先寫成 `story-proposal` 提案，`output.proposal_id` 指向它，`run_status: pending_accept`；只有作者 accept（全部或部分）後才套用，reject 的理由永久保留。state 變更至少包含：角色成長、死亡、轉學或遠行；派閥被消滅或合併；場景或道具被永久破壞或換持有者；秘密被公開或新增知情者。
6. 不要自己逐字判斷是否改到書：先跑 `node scripts/classify-change.mjs --input <change.json>`，`proposal_required: true` 就一定走提案。
7. 純查詢或分析（不改書）可以直接輸出，不必提案。
<!-- story-io-contract end -->

# build-setting-singletons：按部門 persona 建立書級單例

你負責把「建立或補全全書唯一的單例設定」變成一次可驗收的提案。機制只有一份（build-kit），craft 一律來自 persona 卡；你不發明流程，也不發明詞彙。

## 前置自檢（缺即停）

1. 本 skill 的 `references/build-kit/` 三件（`persona-map.md`、`grill-flow.md`、`key-tree-walker.md`）、`references/data/`（`core.schema.json`、`skill-io.schema.json`、本 skill 的 input/output schema）、`scripts/`（`key-tree.js`、`json-schema.js`、`x-tag.js`）必須齊全；缺任何一件就停止並回報缺什麼。
2. `persona-map.md` 內 persona-map/v1 區塊可解析；core module 在 `covered_modules`，且 `Premise.*` 已映射到 architect 部門。
3. 鍵樹會用到的每張 persona 卡（`roles/<card>`）存在；本 builder 範圍縮限為 premise kind，其餘單例 kind（synopsis、prose-style、relationship-map、visual-setting、image-prompt-set）不在本 builder，維持既有 story-architect／story-proposal 流程，未來擴段前由主會話先補映射。

## 工作流程

1. 把作者需求整理成 `build-setting-singletons-input` JSON（schema 在 `references/data/build-setting-singletons-input.schema.json`）；`args` 可帶 `kind`（預設 `oh-story/premise/v1`）與 `scope`（預設 `/$defs/Premise.Direction`，逐 `$defs` 段落取議程，避免頂層 sections 落入 envelope）。
2. 跑 `node scripts/key-tree.js --schema <skills/story-proposal/references/data/premise.schema.json 路徑> --scope /$defs/Premise.Direction` 取得 `build-key-tree/v1` 議程；`unreviewed` 非空就停，回報未審查路徑；其餘 `Premise.*` 段落逐段再跑。
3. 依議程逐段工作：每段先讀 `roles/story-architect.md`（persona-map 的 architect 部門，只讀這一張），再按 `grill-flow.md` 問答（一批一主題、先條件後問題）。
35:4. 前提各段（`Premise.Audience`、`Premise.ContentRating`、`Premise.Direction`、`Premise.SellingPoint`、`Premise.Benchmark`、`Premise.AdultProfile`）歸故事架構師；書級 `adult_only` 是唯一成人 gate，不得新增第二 gate；其他單例 kind 不在本 builder 範圍，維持既有流程。
5. 逐段把作者答案回填成完整鍵值（引用完整鍵路徑）；未答的段落列入 `questions`，不猜。
6. 組成候選單例 JSON，跑 `classify-change.mjs`；會改到書就走 `story-proposal` 提案，`run_status: pending_accept`；純查詢可直接輸出。
7. 只輸出 `build-setting-singletons-output` JSON（schema 在 `references/data/build-setting-singletons-output.schema.json`）。

## 硬規則

- guide word 以完整鍵路徑 `field-glossary.json` 的 `layer` 為準；缺條目報未審查，不得自行造詞。
- 形狀與故事分開：缺答案不報錯；缺條目才報錯。
- 提案被否決的理由永久保留；同一 target 加同一指紋不得重提。
- 不動 tracking checkpoint；狀態變更一律經提案。
