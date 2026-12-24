# Agent Note: 卷綱落盤走提案優先

Status: Implemented

## Problem

`volume-plan.js` 的 `writePlan`（以及 `story-sim.js plan init/regen/edit/accept/reject/apply`）直接改寫 `outline/volume-NNN.events.json`，是 canonical 大綱產物裡少數還沒進 propose→apply 的寫入者。手改或未經.accept 的卷綱可以落盤，而且 `plan apply` 會先動角色狀態與觸發記錄才改卷綱，中斷會留半套。

## Decision

- 新增 `volume-plan` numeric target（`apply: 'external'`，`outline/volume-{NNN}.events.json`），加入 `opening.volume-outline` 與 `volume.next` 兩個 node；卷號按 `targets.js` 正規化，所以 `volume-01.events.json`、`volume-1.events.json`、`volume-plan:01` 是同一個目標。
- 新增 `volume-plan-gate.js`：重用 `project_layers.js` 的 sibling-require 模式（`proposal-ledger.js` 的 `listProposalFiles/readProposalFile` 加 `targets.js` 的 `parseTarget/formatTarget`）。只有 `item_status='accepted'` 且 `op ∈ {create, replace, append}` 才開門；`delete` 不開。
- 門放在 `writePlan` 統一攔截；冪等重寫（位元組未變）不寫也不需提案；作者自訂名的卷綱檔、書目錄外的檔不受管。`plan apply` 另加前置 fail-fast，在動 tracking 之前就擋下。
- 門拒絕時印出確切的 `proposal.js create → accept → 重跑` 指令，非零退出，不寫任何檔。
- `story-sim.md` 與 `target-registry.md` 同步。

## Alternatives considered

- 把門放在 `savePlanChecked` 而非 `writePlan`：拒絕。`writePlan` 是所有卷綱寫入的共同瓶頸，放這裡才不會漏掉直接呼叫。
- 以目錄而非檔名判定歸屬：拒絕。同一目錄可能放作者自訂工作檔，宣告過的路徑形（`volume-NNN.events.json`）才能精確對應 target。
- 讓 proposal 直接寫卷綱：拒絕。CK3 語意與驗證歸 story-sim，提案只記決定。

## Consequences

- 既有測試與 demo fixture 用 `plan.json` 這類自訂名寫卷綱，因此不受門管；把它們改成 canonical 檔名會需要為每本 fixture 補提案，本工單不動 fixture。

## Verification

- `scripts/tests/volume-plan-proposal-gate.test.mjs`：12 pass（無提案拒絕且位元組不變、正式 create→accept 後落盤、否決與 delete 不開門、跨卷不誤開、冪等、自訂名不受管、plan apply 不碰 tracking）。
- 完整 `pnpm test:scripts`：1643 pass、0 fail。
- `ael reconcile`：0 divergence／0 absence；`ael check --strict --depth` 0 errors（`ael.lock` 補記 `normalizeJsonTarget` 簽章後）。

來源：`2026-12-23-propose-apply-program.md`，以及 2026-12-24 的製作人裁定。
