# Agent Note: 角色管線與章節重播對帳

Status: Implemented

## Problem

角色設定、追蹤狀態與拆文結果各自為政：角色 JSON 沒有從 prompt 產生的固定出口，拆文只產生 `characters/` 分析資料而沒有回到追蹤，追蹤狀態也無法從章節證據重建或比對。版本號又在多份 SKILL.md 各寫一次，早已漂移。

## Decision

- `settings/characters/<slug>.json` 是作者設定；`story-sim.js derive` 單向投影成 `tracking/personal/<slug>.json`，只補缺、只升等級、冪等。
- 拆文或匯入把章節證據寫成 `state-changes` 文件（`{chapter, character, action, entry|kind+id, reason}`）。
- `story-sim.js replay --states ... --changes ...` 依章節順序重播，每一步都用 `validatePersonState` 驗證，並比對磁碟狀態列出 `DRIFT`；預設只檢查，`--write` 才回寫。
- 有漂移時先修章節或變更清單；會改到書的結果仍走 `story-proposal` 提案。
- `agents_version` 只有一個來源（story-long-write/SKILL.md），`check-oh-story-index.ts` 掃描所有 SKILL.md 的提及，數字不一致就失敗。

## Consequences

- 分析結果可以重播、可對帳，不再直接改狀態。
- 舊的 `skills` 物件資料要人工轉成新的條目陣列。
- 重播逐步驗證，長變更清單的成本是線性的。

## Verification

- `pnpm test:story-sim`：93 項（含重播排序、漂移、未知角色、非法等級、移除不存在條目）。
- `pnpm test:schemas`、`pnpm assets:check`、`pnpm verify` 全過。
