# Agent Note: antqueen-2029-trimmed fixture

Status: Implemented

## Problem

模組測試需要一份接近現行版、但小到能快速材料化的範例書。既有底册 `蟻后的前夜` 只到第 13 章，外部的 2029 工作書有第 21–26 章與舊格式目錄；整本複製會帶進 `.story/work`、`追踪.old/` 與 `正文.old/`，也讓 fixture 失去「可審的最小例」的性質。

## Decision

新增 sub fixture `scripts/demo-fixtures/story/antqueen-2029-trimmed/`，是底册的 overlay（`base: 蟻后的前夜`、`remove: []`）：

- 只加第 21–23 章的現行版正文（逐字複製）與大綱兩層（`sequence-001.json`、`chapter-cuts.json`）的追加列。
- 不生成、不複製 tracking：來源書自己的帳也只到第 13 章，替 21–23 章編狀態會違反搬運保真。材料化後是「正文領先於主帳」的導入場景，主帳沿用底册第 13 章的 checkpoint。
- 不收第 24–26 章、舊格式 `outline/`、`追踪.old/`、`正文.old/`、`.story/work/`。
- `scripts/demo-fixtures/sources.json` 登錄來源與裁剪規則；fixture 自己的 README 記同樣的事與實測指令。

消費端是 `scripts/tests/demo-fixture-antqueen-2029-trimmed.test.mjs`：斷言 overlay 形狀、材料化後三章正文在場、主帳停在 13 章、`checkProject` strict 不拋、`sequence_view` 解析 21–23、`book_lint --strict` 只有 README 記錄的那一筆 N008。

## Alternatives considered

- 獨立具（複製整份底册）：拒絕，那是 overlay 慣例要避免的重複，68 KB 對 388 KB。
- 用 `tracking_commit draft` 替新章生成追蹤：拒絕，等於替正文另編狀態，不是搬運。

## Consequences

測試若把 `state_revision` 或底册細節也鎖進斷言，会與底册守門測試雙重鎖死；新測試只斷言本具 README 文件化的狀態。

## Verification

- `node --test scripts/tests/demo-fixture-antqueen-2029-trimmed.test.mjs`：6 pass。
- `node --test scripts/tests/fixture-overlay.test.mjs scripts/tests/demo-fixture-antqueen.test.mjs`：全綠（底册未被傷到）。
- `ael check --strict --depth`：0 errors。
