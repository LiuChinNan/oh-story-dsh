# Agent Note: propose→決定→apply 成為全部工作流的預設

Status: Implemented

## Problem

`2026-12-23-chapter-propose-apply.md` 只加了章節的兩步管線，但一步版 `chapter commit`／`accept-current-length` 與 `tracking_commit.js commit` 仍是預設入口。那等於同一個寫入有兩個預設，作者與代理分不清什麼時候該先看候選。製作人 2026-12-23 裁定：全部工作流的預設改成 propose→決定→apply，投影合併已接受與未決候選。

## Decision

- `storyctl chapter` 只留 `check`、`propose`、`apply`。`commit` 與 `accept-current-length` 子指令移除；接受當前字數改成 `propose --accept-current-length` 的旗標，品質關卡仍在 propose。
- `tracking_commit.js` 的 CLI 移除 `commit`；`propose` 與 `apply` 是唯一入口。`propose --json` 輸出含 `header` 與 `fragments`，呼叫端存成 `FRAGMENTS.json`，可先否決片段再 `apply`。
- 投影規則不變：accepted 與未決 candidates 都投影，只有 rejected 被排除（`2026-12-21-review-projection-merges-candidates.md`）。
- `proposal-adopt.js` 仍用 `commitThroughReview`：那裡的提案本身就是決定記錄，這一步是決定後的投影，而且它的 journal 冪等／恢復建立在單一鎖內的一次操作上。把它拆成 propose 與 apply 兩次鎖會多出中間狀態的競態；保留並在程式註解說明。
- 檢查結果的 `available_actions` 改說 `propose`、`propose-with-ack`、`propose-accept-current-length`。

## Alternatives considered

- 保留一步版給自動化流程（import、review）：拒絕。製作人要的是單一預設；要快速投影就连跑 propose 與 apply，不必留一個隱藏寫入的名字。
- 一次刪掉 `commitThroughReview`：暫不。它只剩 proposal-adopt 與一個單元測試在用，改名或併入 adopt 的 journal 是下一步，不是這次的預設切換。

## Consequences

- 章節流程與 review／import 文件都要寫兩條命令；工作目錄多 `fragments.json`，apply 成功後刪除。
- 作者不決定也能 apply（候選照樣投影）；「決定」是可選的審查，不是必要步驟。
- 既有引用一步版的文件全部更新；沒有相容別名。

## Verification

- `node --test scripts/tests/tracking-*.test.mjs scripts/tests/chapter-propose-apply.test.mjs scripts/tests/proposal-adopt-cli.test.mjs scripts/tests/review-contract.test.mjs`：176 pass，0 fail。
- `ael reconcile`：0 divergence、0 absence；`ael check --strict --depth`：0 errors。

來源：`2026-12-23-chapter-propose-apply.md`、`2026-12-21-review-projection-merges-candidates.md`，以及 2026-12-23 的製作人裁定。
