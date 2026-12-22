# Agent Note: 秘密歸屬由帳本投影，角色文件不存指標

Status: Implemented

## Problem

2026-12-13 的知識分層筆記留下一條未決項：`character.dramaturgy.secret` 要不要另加 `secret_fact_id`，指向 `tracking-fact`。同一個筆記列出的其他未決項已陸續落地：`tracking-secret` 的持有者欄位已刪、`world.reveal` 已刪、`chapter-card.foreshadow` 隨章卡作廢。

真正的問題是：`secret_fact_id` 提供的連結，帳本是否已經會算？會。秘密的持有者是 `tracking-knowledge` 的 `holder_id`，事實關於誰是 `tracking-fact` 的 `subject_id`，是否刻意藏著是 `tracking-fact` 的 `secret`。三者合起來就能回答「這個角色握著哪個秘密」。再加一個 stored pointer，等於把可推出的關係存成第二份宣告。

## Decision

不新增 `secret_fact_id`。改成唯讀投影，讓既有的三個欄位被查得到：

1. `tracking-state.js` 的事實目錄保留 `truth`、`subject_id`、`secret`，讀者狀態照舊。這只是把已在磁碟上的欄位帶進記憶體，不是新格式。
2. `tracking-query.js` 新增 `secrets()` 與 `characterSecrets(id)`：
   - `secrets()` 列出每個 `secret: true` 的事實、它的主體、讀者是否已知，以及截至查詢章已有認知的持有者。
   - `characterSecrets(id)` 只留與該角色有關的秘密：他是持有者、事實關於他，或兩者皆是。
3. `tracking_query.js` CLI 新增 `secrets [characterId]`，`query --kind` 也接受 `secrets` 與 `character-secrets`。
4. `writer-prompt-assembly.js` 在續寫狀態之後注入活躍角色的秘密投影。
5. `knowledge_report.js` 輸出新增 `secrets[]`（事實 id、命題、主體、讀者已知、知情者），schema 同步，`normalizeTypedKnowledge` 保留 `secret` 與 `subject_id`。

角色文件維持 `Dramatic.secret` 自由文字，它是角色在地的說法，不是狀態。

## Alternatives considered

- 方案 A：在 `Character.Dramaturgy` 加 `secret_fact_id`。優點是機械可檢、設定檔直接跳到事實。缺點是設定層反向依賴 `tracking/` 路徑，而且現有大約二十個 fixture 角色的 `secret` 多數是氣味而不是可命題的事實，硬遷移會製造垃圾事實。只有在出現「必須只讀角色檔就定位事實」的消費端時才升級。
- 保留雙寫並靠對帳器：兩份資料永遠有漂移風險，而且對帳器只報告、不補寫，不是長期解法。
- 完全刪掉 `Dramatic.secret`：會失去作者規劃角色時可讀的秘密描述；帳本回答的是狀態，不是意圖。

## Consequences

- 沒有新增真相來源，也沒有跨層 stored reference；祕密狀態只有一份。
- 角色文字與事實命題之間沒有機械一致性檢查；這是選投影而非指標的代價。
- `tracking-state.js` 的事實目錄變胖一點點（三個純量），所有 consumer 共用同一份語義。
- `proposal-tracking-views.js` 不再從事件 entry 讀已刪除的 `sections.reader`；讀者摘要改取主帳列已有的投影，避免 entry 覆蓋成空值。
- `docs/api/index.html` 由 `scripts/build-api-diagrams.mjs` 重新產生，不再印出 `reveal_status`／`reveal_chapter`。

## Verification

工作區已執行，未提交：

- `node --test --test-concurrency=4 scripts/tests/`：1531 tests，1531 pass，0 fail。
- `node scripts/sync-shared-assets.mjs --check`：exit 0。
- `node scripts/build-api-diagrams.mjs --check`：exit 0。
- `node --test scripts/tests/tracking-query.test.mjs scripts/tests/knowledge-report.test.mjs`：新增的秘密投影與報告投影測試皆通過。

來源：`.agents/notes/proposed/architecture/2026-12-13-knowledge-layers.md`；`packages/knowledge/oh-story/shared/scripts/tracking-state.js`、`tracking-query.js`、`tracking_query.js`；`packages/knowledge/oh-story/skills/story-long-write/scripts/knowledge_report.js`、`writer-prompt-assembly.js`；`packages/knowledge/oh-story/skills/story-long-write/references/data/knowledge-report.schema.json`；`packages/knowledge/oh-story/skills/story-proposal/scripts/proposal-tracking-views.js`。
