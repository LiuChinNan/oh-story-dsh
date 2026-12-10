# Agent Note: 卷流程以規劃章數收束

Status: Implemented

## Problem

`story-flow.ts` 的卷層原本只在「已記錄章節全部採用」時視為完成。排了 10–12 章章綱卻只寫 1 章，卷末體檢就會提前開啟；`currentChapter` 也不會產生下一個規劃章節，作者無法靠 `nextStep` 走到後續章節。另外，卷末體檢直接檢查 `volumeOutlineReady`，停用 `volume.outline` 後仍被它擋住，與「停用步驟即退出流程」的規則矛盾。

## Decision

- `currentChapter` 在已記錄章節全部採用、且未達規劃章數時，回傳下一個規劃章節（合成物件），讓章節五動作逐章前進；已達規劃章數才回傳 `undefined`。
- 卷末體檢的 prerequisite 改走 `after("volume.outline", ...)`，並要求已記錄章節數不少於規劃章數；停用卷綱步驟時一併解除。
- 每章動作的 progress 分母取 `max(1, chapterOutlines, chapters.length)`，10 章規劃只記錄 1 章時顯示 1/10 而非 1/1。
- `validateFlowState` 接受 `FlowOptions`，回報未知的停用步驟 id，並回報「卷末體檢早於規劃章數」。
- 停用「採用」時章節保持開啟的既有決定不變（見 `2026-12-11-story-flow-registry.md`）。

## Alternatives considered

- 只在卷末體檢加章數檢查：最後一章採用的下一步會直接卡死，`nextStep` 無路可走，因此不可行。
- 讓呼叫端在每章後自行補一筆新章節：把流程正確性推給 UI，且從空狀態走 `nextStep` 到不了後續章節。

## Consequences

- 卷層進度分母隨規劃章數成長；實際章數超過規劃時以實際章數為準。
- 卷末體檢不會在章節不足時開啟；狀態檔若已記錄體檢完成，`validateFlowState` 會回報不一致。

## Verification

- `pnpm --filter @oh-story/dsh exec vitest run tests/story-flow.test.ts`：40 項通過。
- `pnpm verify`：通過（20 個測試檔、201 項）。
