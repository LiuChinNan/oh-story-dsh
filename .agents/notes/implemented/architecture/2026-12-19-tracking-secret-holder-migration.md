# Agent Note: 秘密帳本不再存持有者，遷移規則是 belief 邊

Status: Implemented

## Problem

`tracking-secret.sections` 繼承 core 的 `Fact` 片段，因此同時有 `fact_id`、`holder_ids`、`hidden_from_ids`；同一條「誰知道」的關係也存在于 `tracking-knowledge` 的 belief 邊與 `Fact.secret`。三份表示会在同一本書裡漂移，且 secret 的持有者與 belief 的 holder 是兩種身分寫法。

## Decision

- `tracking-secret.sections` 不再 allOf core `Fact`。只留 `fact_id`、`notes`、`stakes`、`status`、`revealed_at_chapter`。
- 持有者與被隱瞞者由 `tracking-knowledge` 的 belief 邊表示：持有者是有效 belief，被隱瞞者是沒有 belief（或 `believes_false`）。

一次性遷移（舊書匯入時）：

- 每一條 `holder_ids` 的值 `H`：若沒有 `(holder_id=H, fact_id=F)` 的 belief，建立一條 `belief_state: knows`、`learned_from: assumed`、`evidence_refs` 指向原 secret 文件的 belief 邊。
- `hidden_from_ids` 不建立邊；沒有邊就是 unaware。若該人已有 `believes_false`，保留原狀態。
- 遷移後刪掉 `holder_ids`、`hidden_from_ids` 兩個鍵。

`Character.HoldingSecret.hidden_from_ids` 尚未刪除；它現在是 `Ref`，但仍是同一關係的第二份表示，下一步再處理。

## 追加：world.reveal 也刪除

`world.sections.reveal`（`World.RevealTiming`：`reader_at_chapter`、`characters_at_chapter`、`method`）是同一組揭露的第三份表示。已從 `world.schema.json` 刪除，連 `$defs.World.RevealTiming` 一起。

一次性遷移：

- `reader_at_chapter` 併入該世界設定對應事實的 `Fact.reader`（沒有事實就先建一條 `tracking-fact`，`subject_id` 指向世界實體）。
- `characters_at_chapter` 對每個相關角色建立 `learned_from: assumed`、`learned_at.chapter` 等於該章、`belief_state: knows` 的 belief 邊。
- `method` 併入對應的 `Reveal.method` 或 belief 的 `evidence_refs`。

## 追加：Character.HoldingSecret 刪除

角色快照的 `Character.HoldingSecret`（`fact_id`、`stakes`、`hidden_from_ids`）與 `tracking-secret` 是同一件事的兩份表示。已從 `character.module.schema.json` 刪除，`snapshot.js` 不再把 State 的 `secrets[]` 投影成它。

一次性遷移：

- `state.secrets[]` 的每一條：若它是純文字，先建一條 `tracking-fact`（`statement` 等於該文字、`truth: unknown`、`subject_id` 指向該角色），再建 `belief_state: believes_true`、`learned_from: assumed` 的 belief 邊。
- `hidden_from_ids` 不建邊；沒有邊就是 unaware，已有 `believes_false` 則保留。
- 快照不再輸出這個 class；舊快照在讀取時忽略該段，不做相容層。

剩下尚未刪除的重複：`Character.HoldingKnowledge` 與 `personal.secrets`。

## 追加：Character.HoldingKnowledge 與 personal.secrets

兩者也已刪除：`character.module.schema.json` 不再有 `Character.HoldingKnowledge`、`holding_knowledge`，`Character.State` 不再有 `secrets`；`story-sim` 的必填欄位、NPC 產生器、個人狀態驗證與 volume-plan 的持有摘要同步移除。

一次性遷移：

- `holding_knowledge[]`：每一條轉成 belief 邊，`belief_state: knows`、`learned_from: assumed`、`learned_at.chapter` 取 `learned_at_chapter`、`confidence` 照抄。
- `personal.secrets[]`：每一條純文字先建 `tracking-fact`（`statement` 等於原文、`truth: unknown`、`subject_id` 指向該角色），再建 `believes_true` 的 belief 邊。
- 舊快照與舊個人狀態的這兩個欄位在讀取時忽略，不做相容層。

可執行的遷移：`packages/oh-story/.../story-long-write/scripts/knowledge_migrate.js`（預設乾跑，`--apply` 才寫入並移除舊欄位）。它讀 `tracking/secret`、`tracking/personal`、`tracking/characters` 的舊欄位，建立缺少的 `tracking-fact` 與 `tracking-knowledge`，同一 `(holder, fact)` 不重複建邊，並可重複執行。

## Alternatives considered

- 保留 holder 名單並讓 belief 引用它：那是第二份真相。
- 把 hidden_from 轉成 `unaware` 的 belief：邊的缺席已經表示 unaware，多存只會增加噪音。

## Consequences

- 秘密只剩「哪個事實、什麼風險、處置狀態」；誰知道由 belief 回答。
- 舊書需要一次性遷移，否則舊 secret 的持有者會消失。
- 沒有 migration-map 的改名項，因為這是型別與語意的刪除，不是欄位改名。

## Verification

- `node --test scripts/tests/proposal-*.test.mjs scripts/tests/classify-change.test.mjs scripts/tests/knowledge-schema.test.mjs scripts/tests/knowledge-report.test.mjs scripts/tests/tracking-commit-views.test.mjs`：79 tests、0 fail。
- `node scripts/check-oh-story-schemas.mjs packages/knowledge/oh-story`：schema lint OK。
