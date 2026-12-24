# Agent Note: 標點正規化改作用於 JSON 正文候選

Status: Implemented

## Problem

`normalize-punctuation.js` 是 530 行、直接改寫 `.md` 的 CLI；它是少數還沒進 propose→apply 管線的寫入者。正文候選（`proposal.js` 的 `chapter:{N}` item）形成與 apply 時都沒有標點守門，手改候選可把未正規化正文寫進書。

## Decision

製作人 2026-12-24 裁定薄克隆共用核心：

- 抽出 `normalize-punctuation-core.js`（純規則，無 CLI 副作用），匯出 `normalizeDocument`、`splitLinesKeepingEndings`、`loadStyleWhitelist`、`styleSpans`。
- 原 `normalize-punctuation.js` 改成薄 CLI，只換 require 來源；20 種旗標組合的 stdout、stderr、exit code 與寫出內容與 HEAD 逐字相同。
- 新增 `normalize-punctuation-json.js`：讀 JSON 的 `after`／`body`／`text` 欄位，呼叫同一個核心；`--check` 唯讀回報 findings，匯出 `normalizeJsonTarget`。
- 候選形成時（`proposal-create.js`）對 `chapter` item 的 `after` 跑核心正規化；候選本身就是最終正文，Review 權威不分裂。
- apply 前（`proposal-accept.js`）跑唯讀守門：未正規化的候選（手改過）被拒絕並指出修復指令，apply 不改寫候選。
- manifest 與 AEL 同步：core 五個 consumer、json CLI 兩個 consumer（`story-long-write`、`story-proposal`），`story-proposal` 也取得 `style-whitelist.js` 副本因為 core 依賴它；`docs/reference/repo-map.md` 的腳本計數 51→53；`.gitignore` 補兩條生成副本；`ael.lock` 以 architect 更新。

## Alternatives considered

- 完整克隆 530 行規則到 JSON 版：拒絕，會製造第二套標點真相，違反 `shared_scripts_single_source`。
- apply 前改寫候選：拒絕，作者批准 A、落盤 normalize(A) 會分裂 Review 權威；改成形成時正規化加唯讀守門。

## Consequences

- `storyctl chapter check --fix-punctuation` 仍是正文落盤前的選擇性修復，走原 md CLI；標點守門覆蓋的是 JSON 候選路徑。
- `story-proposal` 多三份生成副本（core、json CLI、style-whitelist），全部由 `sync-shared-assets.mjs` 管理。

## Verification

- `scripts/tests/normalize-punctuation-json.test.mjs`：13 pass（含 md 與 json 等價、--check、白名單、拒絕）。
- `scripts/tests/proposal-punctuation-gate.test.mjs`：2 pass（形成時正規化、手改候選被唯讀擋下）。
- 完整 `pnpm test:scripts`：1631 pass、0 fail。
- `node scripts/sync-shared-assets.mjs --check`：exit 0。
- `ael reconcile` 0 divergence／0 absence；`ael check --strict --depth` 0 errors（architect commit 接受 `.ael/` 改動）。

來源：`2026-12-23-propose-apply-program.md`，以及 2026-12-24 的製作人裁定。
