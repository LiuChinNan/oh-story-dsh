# Agent Note: 匯入 tracking 改為每章一筆交易

Status: Implemented

## Problem

`39425b79` 讓匯入的正文每章一筆提案，但 tracking 仍是一筆截至第 N 章的 baseline。`import-tracking.md` 明說證據取自 `deconstructions/{导入书名}/` 的摘要與 `outline/`，不重讀原文；巴結論是反推出「合併後狀態」，沒有每章快照。這讓已匯入的書在 Phase 4 之後雖然有逐章正文提案，卻沒有逐章 tracking 交易，也無法逐章審查與否決 tracking 候選。

製作人 2026-12-24 裁定：匯入 tracking 也要每章一筆，可逐章審。

## Proposal

- 新增逐章交易匯入路徑（在 `story-import` 的 Phase 4）：對第 1..N 章，每章產生一份合法 chapter transaction（`mode: append`、`chapter: k`、`expected_state_revision: k-1`），含該章 `delta`、`context` 與有證據的 `character_snapshots`／`personal_snapshots`。
- 證據來源仍是拆文摘要與既有 `tracking/records/ch-NNN.md`（不重讀原文，沿用 context limit 紀律）；每章都走 `tracking_commit.js propose` → 作者決定 → `apply`，与章節預設一致。
- 若某章缺足夠證據（例如沒有角色快照或沒有本章結果），該章拒絕並點名缺什麼，绝不猜或補佔位，符合搬運保真。
- `tracking_commit.js init` 的 `last_chapter: N` baseline 保留作為「只有合併證據」時的降級路徑，但不再是匯入的預設；`import-tracking.md` 與 `SKILL.md` 同步改寫預設。
- 每章交易的 `expected_state_revision` 逐章遞增，所以順序套用時天然阻擋跳章或重播；與 personal 併進章節交易（`2026-12-24` 裁定）共用同一個 `personal_snapshots` 欄位。

## Alternatives considered

- 維持一筆 baseline，只把正文逐章提案：已由製作人否決。
- 重讀原文逐章反推快照：拒絕，違反「只要看拆文／script folder、分次看」的 context 限制與搬運保真。
- 用 `tracking_commit init --last-chapter N` 一次寫完再補假 delta：拒絕，那會捏造每章狀態。

## Risks

- 拆文摘要的粒度未必足以支撑每章快照，可能出現大量「證據不足」拒絕；這是如實回報，不是工具失敗。
- 每章 propose→apply 的次數隨章數線性成長；可先批次試算（不寫）一次列出全部缺口，再逐章落盤。
- 既有已匯入的書仍只有 baseline，遷移到逐章交易需要重新反推，不在本提案第一步。

## Verification

- `scripts/tests/import-chapter-tracking.test.mjs`：6 pass，涵蓋乾跑報告缺證據、缺證據拒絕且零寫入、1..N 逐章提交（Review 候選與 checkpoint 修訂逐章前進）、與一筆 baseline 匯入的 `tracking/` 逐位元組相同、`personal_snapshots` 落盤與 manifest、非連續章節與缺少第 0 章主帳被拒。
- 完整 `pnpm test:scripts`：1670 pass、0 fail。
- `ael reconcile`：0 divergence／0 absence；`ael check --strict --depth`：0 errors、0 warnings。

來源：`39425b79`、`import-tracking.md`，以及 2026-12-24 的製作人裁定。
