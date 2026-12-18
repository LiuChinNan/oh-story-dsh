# Agent Note: manage_analysis_run 的 module 拆分

Status: implemented

## Problem

`packages/knowledge/oh-story/skills/story-long-analyze/scripts/manage_analysis_run.js` 有 2011 行、61 個 top-level function、1 個 `RunError` class，同時負責執行狀態、章窗規劃、批次快取、模型輸出解析、commit／repair／split 命令、散文統計與 CLI。

同一輪量到的另兩個大檔：

- `story-long-write/scripts/build_writer_prompt.js`：2071 行、65 個 function、0 個 class；其中 `build()` 約 450 行，但其餘是大量小型的檔案／大綱／ Benchmark／genre 抽取。
- `story-short-write/scripts/author_memory_commit.js`：1970 行、105 個 function、2 個 class；檔內已有 Stores／Validation／Routing／Transactions 四段註解，但它在 long／short write 各有一份，是 `AGENTS.md` 的刻意例外，拆一份等於要同步拆兩份。

## Proposal

先拆 `manage_analysis_run.js`，因為它是單一副本、concern 群最清楚、且狀態與 IO 的邊界和 tracking_commit 相似。建議切片：

- `analysis-run-state.js`：`RunError`、`normalized`、`readIndex`、`rangeMd5`、`decodeProgress`、`emptyState`、`loadState`、`finalStatus`、`renderState`、`writeState`。
- `analysis-run-plan.js`：章窗解析、`minPlotPoints`／`maxPlotPoints`、`charsByChapter`、快取路徑與批次清單、`chunkRange`、`compactRangesPairs`、`invalidBatchTargets`、`planCommand`。
- `analysis-run-parse.js`：`parseBatchId`、`compactField`、`mapEnum`、`parsePlotPoints`、`tokensEqual`、`parseModelOutput`、各 `render*` 與 `parseCache`。
- `analysis-run-commands.js`：`commitFromCache`、`commitCommand`、`repairCommand`、`splitCommand`、`stageRequiredOutputs`、`markStageCommand`、`digestCaches`、`digestCommand`。
- `analysis-run-metrics.js`：`computeProseMetrics`、`formatProseStatsMarkdown`、`proseStatsCommand` 與其統計 helper。
- `manage_analysis_run.js` 留 `parseArgs`、`main`、`printHelp` 作為 composition root，理由同 tracking_commit 的 CLI 決策。

## Alternatives considered

- 先拆 `build_writer_prompt.js`：拒絕作為第一步。它沒有明顯的狀態邊界，主要是大量小抽取與一個 450 行的 `build()`；要先確認 `build()` 的段落邊界，成本比 state／commands 高。
- 先拆 `author_memory_commit.js`：拒絕。它有兩份刻意副本，任何拆分都要成對維護，應等 single-source 的兩個候選處理完。
- 不拆，只補測試：拒絕。這三個檔是目前最大的維護風險，且 manage_analysis_run 已有測試網可當安全網。

2026-12-18 完成：state、parse、plan、commands、metrics 五個模組已抽出；`manage_analysis_run.js` 只留 `parseArgs`、`main`、`printHelp` 作為 CLI composition root。

## Risks

- `planCommand` 與各 command handler 共用狀態與解析 helper；若 state 與 parse 沒有先穩定，commands 會反向 require 主檔。
- 快速切檔可能讓 `RunError` 或常數出現兩份；所有模組必須共用同一個錯誤型別。
- 既有的 CLI 行為與輸出格式是契約，切片後必須由現有測試覆蓋，不能只驗 export 存在。
- 目前只有單一 skill 使用，沒有 shared 副本的 manifest 問題；但若之後要跨 skill 共用，要另立 manifest 條目。
