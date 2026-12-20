# Agent Note: 重試簡報同時帶已接受與已否決

Status: Implemented

## Problem

`retryBrief` 只列被否決的條目。部分接受之後，新一輪生成看不到作者已經收下的內容，可能把已定案的部分再提一次；作者否決的理由在，但「這個不要再動」的界線不在。

## Decision

`retryBrief` 回傳 `accepted` 與 `rejected` 兩份記憶：已接受的條目是唯讀，不得重提；已否決的條目保留理由，也不得重提。新方向另記。`formatRetryBrief` 先印「上次已接受（已定案，不要重提）」，再印「上次被否決（不要重提）」。

不列待決條目：`retryBrief` 對仍有待決提案的節點直接拒絕，所以簡報裡不會有待決項。

## Alternatives considered

- 直接把目標文件交給 AI 當上下文：拒絕。文件只有現值，看不到被否決的理由與原文。
- 只列否決、不列接受：是這次要修的問題。
- 讓 retry 刪除舊提案：拒絕。否決記憶要永久保留，新嘗試另存。

## Consequences

- AI 的提示多了一段唯讀範圍；它必須只對尚未決定的工作提案。
- 舊的簡報沒有 accepted 段，但那是輸出格式，不是落盤格式，沒有相容問題。

## Verification

- `pnpm test:scripts`：1474 pass，0 fail。
- `proposal.test.mjs` 斷言 accepted 條目與「已定案，不要重提」；`proposal-pool.test.mjs` 覆蓋空與非空的格式。
