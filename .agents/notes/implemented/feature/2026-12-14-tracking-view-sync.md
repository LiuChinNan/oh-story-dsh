# Agent Note: 追蹤視圖的擁有者與修復入口

Status: Implemented

## Problem

一本書進入條目檔模型後，`tracking/_tracking-state.json` 是主帳，`tracking/context.md`、`foreshadow.md`、`characters/`、`timeline/` 是投影。但 `tracking_migrate.js` 仍把這些投影當成 Markdown 遷移來源，於是：

- 已經遷移好的書重跑 `artifact_migrate.js`，追蹤步驟回報一堆 `conflict`，因為舊 Markdown 與現行主帳算出的 JSON 不同。
- `migration_audit.js` 把新產生的標準視圖檔算成「沒有 JSON 兄弟」的缺漏。
- 視圖過期時沒有獨立修復指令；`tracking_commit.js check --strict` 只會報錯，不會重建。
- `artifact_migrate.js` 的 `ok` 在乾跑有衝突時是 `false`，與它自己的退出碼契約（只有 apply 留下衝突才失敗）矛盾。

## Decision

- 主帳能載入時，追蹤視圖歸 `tracking_commit.js` 擁有；`tracking_migrate.js` 只遷移 `tracking-record`，不再包裝視圖。
- 主帳載入失敗的舊書，行為不變：照舊把 Markdown 視圖包成 JSON。擁有權的判準是「主帳是否合法」，不是版本號。
- `tracking_commit.js` 新增 `sync-views --project DIR [--apply]`：乾跑列出 `create`／`update` 與數量，`--apply` 才寫入；重跑必須回 `changed: 0`。
- `migration_audit.js` 使用同一條擁有權規則，不再把投影算成缺漏。
- `artifact_migrate.js` 的 `ok` 改成 `!failed && !(apply && conflicts > 0)`；乾跑的衝突只是報告。

## Alternatives considered

- 刪掉舊視圖檔讓審計閉嘴：視圖是只讀遺產，刪檔可能帶走作者手改的內容；而且沒有主帳的舊書仍需要它們。
- 讓衝突不算失敗：apply 時衝突代表有檔案沒遷移，不能算成功；只有乾跑可以。
- 讓審計無條件忽略所有追蹤 Markdown：那會掩蓋真正還沒遷移的舊書。用「主帳是否合法」分流才不會兩邊都犧牲。
- 在 `tracking_migrate.js` 裡直接覆寫衝突：違反「衝突不覆蓋」的既有契約。

## Consequences

- 已遷移的書重跑遷移工具是冪等的，不再製造包裝用的 JSON。
- 修復視圖只有一個入口：`sync-views`；它不刪檔，只寫投影。
- 大綱層的舊 Markdown 仍會以 `conflict` 出現在乾跑報告；那是保留原檔的保護，不是失敗。
- `artifact_migrate.js` 的 JSON `ok` 與退出碼現在一致。

## Verification

```text
node --test scripts/tests/artifact-migrate.test.mjs
node --test scripts/tests/tracking-migrate.test.mjs
node --test scripts/tests/migration-audit.test.mjs
node --test scripts/tests/tracking-commit-views.test.mjs
```

四份測試全過（7、5、3、8）。示範書：

```text
node scripts/artifact_migrate.js --book scripts/demo-fixtures/story/让你管账号，你高燃混剪炸全网 --json
# ok true, exitCode 0；tracking 0 planned 0 conflicts；outline 22 conflicts（舊 Markdown）
node scripts/migration_audit.js --book ... --json
# {"markdown":33,"migrated":33,"missing":0,"unstructured":0,"unresolved":0,"body_unaccounted":0}
node scripts/book_lint.js --project ... --json
# {"errors":0,"warnings":0,"allowed":0,"by_rule":{}}
```
