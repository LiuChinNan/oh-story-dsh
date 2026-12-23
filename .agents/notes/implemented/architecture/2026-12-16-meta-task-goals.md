# Agent Note: 元任務最終目標

Status: Implemented

## Problem

這輪工作從「schema 太泛、浪費 token」開始，已陸續完成命名與身分收斂，但沒有把剩下的工作固定成可驗證的目標清單，容易每次從提示詞重新猜範圍。

## Proposal

最終狀態：同一概念只有一個名字、一份定義；實體用 x-tag，詞彙用 slug；規格與程式一致。每一項都以 `pnpm verify` 收尾，一個子任務一個 commit。

- 目標 1（進行中）：角色 catalog 身分改 x-tag。`Character.Profile.id` 是 `XTagId`，`identity.slug` 是可讀 handle，示範角色與測試同步。
- 目標 2：`md_body` 移除。結構化流程直接讀來源 Markdown，未對應文字報錯而不是默默保存。
- 目標 3：`Fact` 合併完成。`holder_id` 與 `holder_ids` 統一成一個概念。
- 目標 4：其餘同名異義欄位逐文件改名（`adult`、`entries`、`state`、`source`、`action`、`effects`）。
- 目標 5：AEL 規格與程式一致。`entity_ids_are_x_tags` 與 `state_is_a_rebuildable_projection` 由架構師接受後進 baseline。
- 目標 6：每次變更同步 glossary、`docs/DATA-CONTRACT.md` 與 `.ael/system.k`。

每回合的固定流程（改檔／重構時）：

- 改檔前：`pnpm ael:pre`（`ael map` 加 `ael contract <file>`），先讀邊界、鎖定符號與 verifier。
- 測試後：`pnpm test:ael`（`ael check --strict --depth`）；`pnpm verify` 已把這步放在最後。
- 若改動影響 component 邊界、不變量或 verifier：先更新 `.ael/system.k`，由架構師接受（`ael check --yes` 或 `git -c ael.architect=true commit`）後才進 baseline。

目標 2 的完整步驟（md_body 移除）：

1. `outline_migrate.js` 改成一次遷移：記憶體結構化、剩餘正文報錯、成功才寫檔且不含 `md_body`；更新 `outline-migrate` 測試。
2. `tracking_migrate.js` 同樣處理；更新 `tracking-migrate` 測試。
3. `proposal.js` 不再寫 `document.md_body = item.after`；只改正文的提案必須指定段落，否則拒絕。
4. 三支都單趟後，從 24 份 schema 的根層移除 `md_body`，並清掉讀取它的程式。
5. 每步都跑 `pnpm verify` 與 `pnpm test:ael`，綠燈才自動提交。

停止規則：若某項改名需要同時改兩個以上擁有者的資料契約，且無法用一份測試證明，就先拆成更小的切片，不硬做。

## Risks

- 目標 1 會動到所有角色 fixture，若驗證不足會留下新舊 id 並存。
- `.ael/` 是唯讀，目標 5 需要架構師接受才能進 baseline。
- 剩餘目標都在同一批 schema 上，平行工單的寫入範圍必須互不相交。

## Verification

```bash
pnpm verify
pnpm test:ael
```

## Landing

2026-12-22 對帳：目標 1（`Character.Profile.id` 是 `XTagId`）、目標 2（`md_body` 已從 schema 移除）、目標 5（兩個 invariant 已在 `.ael/system.k`）已完成。目標 3 另開 `2026-12-22-fact-holder-single-concept.md`，目標 4 另開 `2026-12-22-remaining-schema-name-collisions.md`；目標 6 是持續性的文件同步，不另開筆記。
