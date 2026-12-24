# Agent Note: build-* 車道目標（滾動執行清單）

Status: Proposed

## Problem

build-kit 第一刀（`2026-12-25-build-kit-persona-departments.md`）已落地 ensemble／character 兩薄殼與九張 persona 卡，但 12 組 builder、驗收測試與文件同步尚未排程；需要一份可勾選的滾動清單讓工作自動續行。

## Proposal

每個子任務的完成條件固定為：實作＋單元測試＋`ael check --strict --depth` 0 errors＋自動 `git -c ael.architect=true commit`；平行工單寫入範圍互不相交。

- Phase 1（done）：persona 真相源九卡；build-kit 三件與 key-tree.js；`antqueen-build-sample` fixture；build-ensemble／build-character 薄殼。
- Phase 2（done）：build-faction 薄殼（social module 已入 covered_modules；showrunner 卡 draft）。
- Phase 3：其餘薄殼依 persona-map 開工順序——build-world（world module 補進 covered_modules，production-designer）、build-item（props-master）、build-knowledge（knowledge module，knowledge-editor）、build-narrative（narrative module，story-director）、build-tracking（tracking module，script-supervisor）、build-simulation（simulation 與 rules module，narrative-modeler）、build-review（review module，consistency-checker）、build-registry（registry module 補映射，story-explorer）、build-setting-singletons（premise 等單例 kind，story-architect）。每個薄殼同批把該 module 補進 persona-map 的 covered_modules，並補齊缺卡（registry-catalog 部門目前暫掛 production-designer，需製作人裁定）。
- Phase 4：ensemble 端到端測試——以 `antqueen-build-sample` fixture 為樣本，對「書記一家」式 prompt 走 grill 結構問題 → 多 item 提案草案（不落盤書內產物），測試只驗議程與提案 JSON 形狀。
- Phase 5：文件收斂——`docs/reference/builder-map.md`（builder→module→persona 對照）或併入 persona-map；README／ARCHITECTURE 計數隨每個薄殼更新。
- Phase 6：六張 draft 卡由製作人定稿；定稿後把 persona-map 狀態 draft → ready。

## Alternatives considered

- 一次排滿 12 組再驗：批次太大，違反每子任務可提交的停損。
- 不建清單、逐次口頭派工：狀態不可勾選，自動續行無依據。

## Risks

- 每開一個 module 就要動 persona-map 與 glossary，屬既有權威的正常擴充；若出現映射不了的对象，先回報再補卡，不得硬塞。
- 六張 draft 卡未定稿前，對應 builder 的輸出品質依賴草稿內容；定稿是 Phase 6 的製作人動作。

## Verification

- 每子任務的紅綠證據附在各自提交說明；本清單以勾選狀態為準，不另建第二份狀態檔。

來源：`354bd8b8`、`ced6c8b8`、`fcddbce7` 及製作人 2026-12-25 的 auto-continue 指示。
