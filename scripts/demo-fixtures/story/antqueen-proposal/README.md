# antqueen-proposal：精簡提案帳本

從《蟻后的前夜》第 008 章「教室走廊」的內容做的一份提案與一份候選。它不是完整的提案流程，只放一個 partial 提案，裡面同時有一筆接受與一筆否決。

- `.story/proposals/pending/prop-008-1a2b.json`：`Proposal` 文件。被否決的 item 保留 `after` 原文與 `rejection.reason`。
- `.story/candidates/chapter-008/cand-corridor-pickup.json`：候選稿本體（`oh-story/candidate/v1`，檔案契約在 `candidate.schema.json`）。

驗證：`node --test scripts/tests/demo-fixture-proposal.test.mjs`。
