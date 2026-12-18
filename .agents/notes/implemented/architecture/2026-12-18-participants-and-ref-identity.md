# Agent Note: 報告的 participants 與持有者 Ref 統一

Status: Implemented

## Problem

`knowledge-report` 的 `facts[].characters` 同時被讀成「事件參與者」與「知道這件事的人」。`tracking-event.participants` 是前者，真正回答「誰知道」的是 `known_by`（來自 belief 邊）。同名同形讓讀者與程式都分不出兩者。

同一條身分關係又有三種寫法：`tracking-secret.holder_ids` 是裸 x-tag、`Knowledge.Belief.holder_id` 是 `character:` Ref、派閥是 `faction:` Ref；`Character.HoldingSecret.hidden_from_ids` 還是 XTagId。同一個人在不同文件被算成不同人。

另外 `knowledge_report` 的來源路徑會說謊：角色條目檔被 checkpoint manifest 以 digest 拒絕時，報告仍寫 `characters/<name>.json`。

## Decision

- 報告欄位 `characters` 改名 `participants`，語意固定為「在場的人」。`known_by` 是唯一回答「誰知道」的欄位，參與者不算在內。
- 持有者與被隱瞞者一律用 `<kind>:<id>` 的 `Ref`：`core.$defs.Fact.holder_ids`、`hidden_from_ids`，以及 `Character.HoldingSecret.hidden_from_ids`。
- `characterEntrySources` 接受 checkpoint manifest，只有 digest 相符的條目檔才回報路徑；不符就退回主帳。

這一條推翻 `.agents/notes/implemented/architecture/2026-12-14-schema-property-naming.md` 第 14 行把「`characters` 在 knowledge-report 是參與者」記為可接受的情境差異。舊筆記保留原文，不改成相反內容。

## Alternatives considered

- 保留 `characters`，只加註解：同一個名字仍承載兩種意思，程式無法分辨。
- 為 `participants` 另建一份名單：那是第三份表示，事件已經有 `participants`。
- 只改 core 不改 `Character.HoldingSecret`：同一個 `hidden_from_ids` 仍是兩種型別，正是要消掉的問題。

## Consequences

- 報告的欄位語意與來源一致；世界觀事實與事實目錄條目的 `participants` 為空。
- `tracking-event` 主帳內的 `characters` 與 `unresolved` 的來源路徑 `timeline.<id>.characters` 保留，因為那是帳本內的位置，不是報告欄位。
- `personal.secrets` 仍是自由文字，尚未統一。
- 共用 schema 的副本由 `sync-shared-assets.mjs` 同步，副本是生成物，不進版控。

## Verification

- `node --test scripts/tests/knowledge-report.test.mjs scripts/tests/knowledge-schema.test.mjs scripts/tests/tracking-commit-views.test.mjs scripts/tests/sequence-view.test.mjs scripts/tests/trick-narrative-fixture.test.mjs`：全部通過。
- `node scripts/check-oh-story-schemas.mjs packages/knowledge/oh-story`：schema lint OK。
- `node scripts/build-kind-inventory.mjs --check`：無漂移。
- `node scripts/build-api-diagrams.mjs --check`：重新產生後無漂移。
- `node scripts/sync-shared-assets.mjs --check`：無 drift。
- `ael check --strict --depth`：0 errors、0 warnings。
