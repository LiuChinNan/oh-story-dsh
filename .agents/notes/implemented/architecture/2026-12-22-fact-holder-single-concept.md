# Agent Note: 事實的持有者只留一份：刪除共用的 holder_ids

Status: Implemented

## Problem

同一件事「誰知道這個事實」現在有兩種寫法：

- `core.Fact` 片段有 `holder_ids`（`Ref` 陣列）與 `hidden_from_ids`；`tracking-knowledge` 與 `tracking-secret` 都以 `allOf` 引用它。
- `knowledge.BeliefCore` 有單一的 `holder_id`；`tracking-knowledge.sections` 同時引用 `Fact` 與 `BeliefCore`，所以同一份文件可以同時帶 `holder_ids` 與 `holder_id`，兩者不一致時沒有權威。

這不是假設：`skills/story-long-write/scripts/knowledge_migrate.js` 已把 `tracking/secret` 的 `holder_ids`、`hidden_from_ids` 轉成 belief 邊並刪除；檔頭註解說 `hidden_from_ids` 不建邊，因為「沒有一條邊」就代表 unaware。讀取端早就把 belief 當權威，`Fact.holder_ids` 只是還沒刪掉的舊路徑。

2026-12-16 的元任務筆記把這件事列為目標 3：「`holder_id` 與 `holder_ids` 統一成一個概念」。這是它的後續切片。

## Proposal

一句話：`holder_ids` 不是第二份資料，而是 belief 的投影；投影不該存。

1. 從 `core.Fact` 刪除 `holder_ids` 與 `hidden_from_ids`，不留相容別名（依 AGENTS.md 的「不保留向後兼容」）。
2. 持有者只由 `Knowledge.BeliefCore.holder_id` 表達，一個 holder 一條 belief。
3. 「刻意隱瞞」不等於「不知道」，但它已經有表達方式：belief 的 `state` 是 `unaware`、`learned_from` 是 `deceived`。`hidden_from_ids` 因此不需要獨立欄位。
4. 一次性遷移：對所有仍帶舊欄位的文件跑 `knowledge_migrate.js` 的路徑（目前只處理 `tracking/secret`），產生 belief 後刪欄位。
5. Verifier：一份文件不得同時出現 `holder_ids` 與 belief；遷移後 `holder_ids` 在任何 schema 與書稿都是 0 次。

範圍：`core.schema.json` 的 `Fact` 片段、引用它的 `tracking-knowledge`、`tracking-secret` 與各 skill 副本；`knowledge.schema.json` 不動。

## Alternatives considered

- 保留 `holder_ids` 當索引，驗證它等於 belief 的持有者集合：兩份資料永遠有漂移風險，而且只為了省一次掃描。
- 把 `holder_ids` 移到 `secret` 專屬欄位：只有在有 consumer 需要「未經 belief 也知道誰持有秘密」時才成立；目前唯一的 consumer 是遷移腳本。
- 只改 tracking，不改共用的 `Fact`：共用片段留著舊欄位，下一個 kind 還是會寫出第二份真相。

## Risks

- 舊書稿若沒有 belief，遷移會把 `holder_ids` 轉成 `state: knows` 的粗略 belief；作者要事後補正，這是 `knowledge-layers` 已接受的代價。
- `hidden_from_ids` 轉成 `unaware` 加 `deceived` 會改變語意細節：原本只說「不告訴他」，轉完變成「他被騙」。批次遷移要先統計筆數，必要時只轉 `unaware`，`learned_from` 留空。
- 刪共用欄位會動到所有 skill 的 core 副本；`sync-shared-assets` 與 `assets:check` 要一起跑。

來源：`.agents/notes/proposed/architecture/2026-12-16-meta-task-goals.md` 目標 3；`shared/references/data/core.schema.json` 的 `Fact`；`shared/references/data/knowledge.schema.json` 的 `BeliefCore`；`skills/story-long-write/scripts/knowledge_migrate.js`。

## Landing

2026-12-22 對帳：`8d48100b` 已把 `holder_ids` 與 `hidden_from_ids` 從 `core.Fact` 刪除，該片段現在只剩 `fact_id` 與 `notes`；持有者只由 `Knowledge.BeliefCore.holder_id` 表達。

與本提案的差異：`hidden_from_ids` 沒有轉成 `unaware` 加 `deceived`，而是在遷移時直接刪除，理由沿用 `knowledge_migrate.js` 的立場「沒有一條邊就代表 unaware」。這是已接受的語意簡化，不是遺漏。
