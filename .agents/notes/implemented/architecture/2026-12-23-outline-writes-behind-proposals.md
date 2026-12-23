# Agent Note: 大綱投影的寫入先要有已接受的提案

Status: Implemented

## Problem

`story-*` 的預設是 propose→decide→apply，但大綱投影器仍直接寫 canonical 檔案：`project_layers.js --write` 寫 `outline/sequence-NNN.json` 與 `outline/chapter-cuts.json`，`project-storyboard.js --write` 也寫同一對檔案。`sequence` 早就提案 target（`apply: 'external'`，接受只記決定、由擁有者流程寫檔），`chapter-cuts` 卻沒有 target，作者無從對切點表做決定。

## Decision

- `project_layers.js --write` 與 `project-storyboard.js --write` 是提案閘：輸入要帶 `book`（書根），且每個即將寫入的 target 在 `.story/proposals/accepted/` 都要有已接受、會寫入的 item（`create`／`replace`／`append`；`delete` 不算）。缺提案時 stdout 照常印試算，stderr 印出確切的下一步（create → accept → 重跑），exit 1，一個檔案都不寫。
- 閘只在真的要寫（`--write` 且位元組有變）時生效；冪等的重跑不需要提案。
- 新增 `chapter-cuts` 單例 target（`apply: 'external'`，`outline/chapter-cuts.json`），並把它加進 `opening.chapter-outlines` 與 `volume.chapter-outlines` 兩個 node，否則 `proposal.js create` 會以「target 不屬於 node」拒絕。
- 比對規則是邏輯身分：item 與輸出檔的 target 都經 `targets.js` 的 `formatTarget → parseTarget → formatTarget` 取規範形（`sequence:001` 等於 `sequence:1`），再比字串。
- 讀端重用 `proposal-ledger.js` 的 `listProposalFiles` 與 `readProposalFile`，經 sibling require 載入，照 `proposal-adopt.js` 的 `siblingScript` 既有模式；require 是 lazy 的，dry-run 不載入帳本。
- 輸出檔到 target 的歸屬由檔名推導：`sequence-(\\d+).json` → `sequence:<N>`、`chapter-cuts.json` → `chapter-cuts`；推不出來的輸出檔視為未被覆蓋。

## Alternatives considered

- 在 `project_layers.js` 自寫一個帳本讀端：拒絕。那是同一份存儲契約的第二個讀者，會隨 proposal-ledger 漂移；sibling require 有既存先例且兩個技能同捆出貨。
- 讓 `--write` 直接建立提案或自動接受：拒絕。投影器不是決策者；它只能要求決定已經存在。
- 把 `chapter-cuts` 當 `sequence` 的派生物而不給 target：拒絕。切點表有自己的內容（cut 列、cast、戳記），sequence 重建不出它。

## Consequences

- 大綱投影現在是多一步的流程；拒絕訊息帶著可直接照抄的指令。
- story-long-write 在執行期依賴 story-proposal 的兩個腳本；兩個技能必須一起部署（bundle 本來如此）。
- `project_layers.js` 的 exports 增加 `acceptedWriteTargets`、`missingProposalTargets`、`proposalGateMessage`、`siblingScript`、`targetOfOutputFile`。

## Verification

- `node --test scripts/tests/project-layers.test.mjs scripts/tests/storyboard-projector.test.mjs`：21 pass，含無提案時 exit 1 且兩檔逐位元組不變、有已接受提案時落盤、reject 與 `op delete` 不開門、缺 `book` 為 usage error。
- 完整 `pnpm test:scripts`：1602 pass、0 fail。
- `ael check --strict --depth`：0 errors、0 warnings。

來源：`2026-12-23-propose-apply-program.md` 第一階段，以及 2026-12-23 的製作人裁定。
