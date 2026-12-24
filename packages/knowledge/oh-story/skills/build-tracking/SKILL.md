---
name: build-tracking
version: 1.0.0
description: "依 schema 部門 persona 建立連續性記錄：追蹤表頭、時間線、設定變更流水由場記（script supervisor）逐段 grill，組成完整鍵樹議程後一次提案。觸發方式：/build-tracking、建立時間線、補追蹤記錄、整理設定變更。"
metadata: {"openclaw":{"source":"https://github.com/zenstory-ai/oh-story-claudecode"}}
---

<!-- story-io-contract begin -->
## JSON 輸入與輸出契約

1. 先把作者的需求整理成 `build-tracking-input` JSON（schema 在 `references/data/build-tracking-input.schema.json`）。
2. 缺欄位、型別不對，或值不在 enum 裡時，逐項問作者；不要猜，也不要先做再補。
3. 用 `json-schema.js` 驗證輸入；不通過就停，回報缺什麼。
4. 完成後只輸出 `build-tracking-output` JSON（schema 在 `references/data/build-tracking-output.schema.json`）；需要更多資訊時用 `run_status: needs_input` 並列 `questions`。
5. 會改到書的結果（正文或任何 schema state）先寫成 `story-proposal` 提案，`output.proposal_id` 指向它，`run_status: pending_accept`；只有作者 accept（全部或部分）後才套用，reject 的理由永久保留。state 變更至少包含：角色成長、死亡、轉學或遠行；派閥被消滅或合併；場景或道具被永久破壞或換持有者；秘密被公開或新增知情者。
6. 不要自己逐字判斷是否改到書：先跑 `node scripts/classify-change.mjs --input <change.json>`，`proposal_required: true` 就一定走提案。
7. 純查詢或分析（不改書）可以直接輸出，不必提案。
<!-- story-io-contract end -->

# build-tracking：按部門 persona 建立連續性記錄

你負責把「建立或補全逐場連續性記錄」變成一次可驗收的提案。機制只有一份（build-kit），craft 一律來自 persona 卡；你不發明流程，也不發明詞彙。

## 前置自檢（缺即停）

1. 本 skill 的 `references/build-kit/` 三件（`persona-map.md`、`grill-flow.md`、`key-tree-walker.md`）、`references/data/`（`core.schema.json`、`skill-io.schema.json`、本 skill 的 input/output schema）、`scripts/`（`key-tree.js`、`json-schema.js`、`x-tag.js`）必須齊全；缺任何一件就停止並回報缺什麼。
2. `persona-map.md` 內 persona-map/v1 區塊可解析；tracking module 在 `covered_modules`。
3. 鍵樹會用到的每張 persona 卡（`roles/<card>`）存在；`status: planned` 的部門整段回報 blocked，不得代寫。

## 工作流程

1. 把作者需求整理成 `build-tracking-input` JSON（schema 在 `references/data/build-tracking-input.schema.json`）；`args` 可帶 `kind`（預設 `oh-story/module/tracking/v1`）與 `scope`（預設 `/$defs/Tracking.Header`）。
2. 跑 `node scripts/key-tree.js --schema <shared references/data/tracking.module.schema.json 路徑> --scope /$defs/Tracking.Header` 取得 `build-key-tree/v1` 議程；需要其他段落時另跑 `--scope /$defs/Timeline`、`--scope /$defs/Settings.LogEntry`；`unreviewed` 非空就停，回報未審查路徑。
3. 依議程逐段工作：每段先讀 `roles/script-supervisor.md`（persona-map 的 script-supervisor 部門，只讀這一張），再按 `grill-flow.md` 問答（一批一主題、先條件後問題）。
4. 追蹤表頭（`Tracking.Header`）、時間線（`Timeline`、`Timeline.Item`）、設定變更流水（`Settings.Log`、`Settings.LogEntry`）都歸場記；你只記帳不敘事，狀態變更一律經提案（不改狀態，改誰的狀態歸該物件的主責部門），結構化查詢歸故事資料查詢員（story-explorer），時間線的戲劇編排歸分鏡導演（story-director）。
5. 逐段把作者答案回填成完整鍵值（引用完整鍵路徑）；未答的段落列入 `questions`，不猜。
6. 組成候選記錄 JSON，跑 `classify-change.mjs`；tracking 的 target 一律走 `story-proposal` 提案（由 story-proposal 拒絕直接套用），`run_status: pending_accept`，不接受直接套用。
7. 只輸出 `build-tracking-output` JSON（schema 在 `references/data/build-tracking-output.schema.json`）。

## 硬規則

- guide word 以完整鍵路徑 `field-glossary.json` 的 `layer` 為準；缺條目報未審查，不得自行造詞。
- 形狀與故事分開：缺答案不報錯；缺條目才報錯。
- 提案被否決的理由永久保留；同一 target 加同一指紋不得重提。
- 不動 tracking checkpoint；狀態變更一律經提案。
