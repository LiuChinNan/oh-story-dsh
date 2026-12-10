# Agent Note: 宣告式故事流程步驟引擎

Status: Implemented

## Problem

作者的寫作流程是「開書層 → 卷層（重複）→ 收尾層」，每一步的條件散落在 skill 文件與 UI 分支裡。要新增、調整或停用一個步驟，得同時改多處，無法只挑部分元素試。

## Decision

新增純邏輯的 `packages/dsh-plugin/src/story-flow.ts`：`STORY_FLOW_STEPS` 是資料，每一步宣告 id、層級、標籤、動作、`requires` 與 `done`。`nextStep` 與 `tierProgress` 只走 registry，不認識個別步驟；`disabled` 可逐元素關閉；`validateFlowState` 回報非法狀態。每章五動作（寫、去 AI 味、審查、修訂、採用）是同一份宣告序列。UI 之後只讀 `nextStep`，不再自己判斷。

## Alternatives considered

- 在既有 UI 與文件中繼續加 if 分支：改動快，但每加一個步驟就要動多處。
- 用執行期讀取的 JSON 設定：可改動態，但失去型別檢查與測試重構支援；先用 TS registry，需要動態設定再加載入層。

## Consequences

- 新步驟或新流程是資料編輯加測試，不動 `nextStep`。
- 停用「採用」時章節會保持開啟，這是刻意的：採用是收章的標記。
- UI 尚未接上；下一個切片才是把工作台總覽頁改成讀 `nextStep`。

## Verification

- `packages/dsh-plugin/tests/story-flow.test.ts` 17 項通過。
- `pnpm verify` 通過（20 個測試檔、178 項）。
