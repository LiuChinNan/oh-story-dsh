# Agent Note: 設定文件的結構改寫走提案優先

Status: Implemented

## Problem

`bible-sections.js structureSettings --apply` 是預設乾跑的遷移工具，但一旦 `--apply`，它會直接改寫正典設定 JSON（`settings/characters|factions|world/<id>.json` 與六個單例設定文件）並寫 Review 帳本。那是 canonical 設定寫入，卻不需要任何提案或決定。

## Decision

- `structureSettings` 改成兩段：先算出哪些 target 的位元組真的會變（不寫檔），若其中任何一個缺少已接受、會寫入的提案，就在任何寫入前 `BibleError` 拒絕（設定檔與 Review 帳本都不動），並印出確切的 `proposal.js create → accept → 重跑 structure --apply`。
- 比對規則與 `project_layers.js`、`volume-plan-gate.js` 同源：sibling require `proposal-ledger.js` 的 `listProposalFiles/readProposalFile` 加 `targets.js` 的 `parseTarget/formatTarget`；`item_status === 'accepted'` 且 op 属 `create/replace/append`（`delete` 不開門）。乾跑與位元組未變的冪等重寫不受門管。
- 補齊 `proposal-create.js` 的 `opening.settings` node：加入 `prose-style`、`relationship-map`、`visual-setting`、`image-prompt-set`，讓四個單例設定 target 真的建得出提案（`target-registry.md` 同步，`settings-groups.md` 的已知缺口移除）。

## Alternatives considered

- 把門放在 `bible.js` CLI 而非 `structureSettings`：拒絕。直接呼叫 `structureSettings` 的程式會繞過。
- 以目錄而非邏輯 target 比對：拒絕。設定 target 已有登錄表，正規化的邏輯身分是唯一來源。

## Consequences

- 既有測試 `structures a JSON document still carrying md_body…` 的語意微調：接受提案時 story-proposal 會把文件重寫成 Review 投影結果，所以測試在 accept 後放回仍是兩段式的舊檔，才驗證到「門已開＋落盤」。這是既有行為，不是新門造成。

## Verification

- `scripts/tests/bible-sections-proposal-gate.test.mjs`：9 pass（含紅綠證據：拿掉擲錯後 5/9 紅，復原後 9/9 綠）；`scripts/tests/bible.test.mjs` 34 pass。
- 完整 `pnpm test:scripts`：1652 pass、0 fail。
- `ael check --strict --depth`：0 errors、0 warnings。

來源：`2026-12-23-propose-apply-program.md`，以及 2026-12-24 的製作人裁定。
