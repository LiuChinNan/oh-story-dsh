# Agent Note: build-* 車道目標（滾動執行清單）

Status: Implemented

## Problem

build-kit 第一刀（`2026-12-25-build-kit-persona-departments.md`）已落地 ensemble／character 兩薄殼與九張 persona 卡，但 12 組 builder、驗收測試與文件同步尚未排程；需要一份可勾選的滾動清單讓工作自動續行。

## Proposal

每個子任務的完成條件固定為：實作＋單元測試＋`ael check --strict --depth` 0 errors＋自動 `git -c ael.architect=true commit`；平行工單寫入範圍互不相交。

- Phase 1（done）：persona 真相源九卡；build-kit 三件與 key-tree.js；`antqueen-build-sample` fixture；build-ensemble／build-character 薄殼。
- Phase 2（done）：build-faction 薄殼（social module 已入 covered_modules；showrunner 卡 draft）。
- Phase 3（done）：12 個薄殼全數落地——build-character、build-ensemble、build-faction、build-world、build-item、build-knowledge、build-tracking、build-narrative、build-simulation、build-review、build-registry、build-setting-singletons；11 個 module 全入 covered_modules，pending_modules 清空（kernel 的 Notes 與 premise 的 Premise.* 已補進 architect 映射；synopsis 等其餘單例 kind 於 build-setting-singletons 擴段時補映射）。registry-catalog 部門暫掛 production-designer，待製作人裁定。
- Phase 4（done）：ensemble 端到端形狀測試 `scripts/tests/build-ensemble-e2e.test.mjs`——「書記一家」五成員以 mintUniqueXTag 去重組成多 item proposal-input（character／faction／relation 混排、target 邏輯身分）通過契約驗證；candidate 形狀另驗；antqueen-build-sample 樣本可讀。
- Phase 5（done）：文件收斂——計數（Skills／Roles／kinds／shared scripts）由 docs-facts 測試逼同步；builder→module→persona 對照以 persona-map 單一承載，不另建第二份文件。
- Phase 6（2026-12-25 製作人裁定）：六張 draft 卡維持 draft，不定稿（品質驗收隨使用回饋）；registry-catalog 部門採 A 案，新卡 `catalog-registrar.md`（資料總管）單一主責 Catalog.* 登記；build-setting-singletons 縮限 premise，其餘單例 kind 維持既有流程，擴段前先補映射。

## Alternatives considered

- 一次排滿 12 組再驗：批次太大，違反每子任務可提交的停損。
- 不建清單、逐次口頭派工：狀態不可勾選，自動續行無依據。

## Consequences

- 每開一個 module 就要動 persona-map 與 glossary，屬既有權威的正常擴充；若出現映射不了的对象，先回報再補卡，不得硬塞。
- 六張 draft 卡未定稿前，對應 builder 的輸出品質依賴草稿內容；定稿是 Phase 6 的製作人動作。

## Verification

- 每子任務的紅綠證據附在各自提交說明；本清單以勾選狀態為準，不另建第二份狀態檔。

來源：`354bd8b8`、`ced6c8b8`、`fcddbce7` 及製作人 2026-12-25 的 auto-continue 指示。

## Landing

清單全部收尾：Phase 1（kit＋ensemble／character＋fixture，`354bd8b8`、`ced6c8b8`、`fcddbce7`）、Phase 2（build-faction，`b156eaa4`）、Phase 3／4／5（其餘八個薄殼、端到端形狀測試、文件計數收斂，`e493f5b1`、`1c98f31d`、`54f1344a`）、Phase 6 三項裁定（draft 維持、資料總管新卡、單例縮限，`4503f194`）。原提案 `2026-12-18-schema-builder-skills.md` 的 12 組 builder 由本清單取代並全部落地；後續品質調整走 persona 卡本身的回饋迴路，不再開新車道。

來源：`354bd8b8` 至 `4503f194` 共九筆提交。
