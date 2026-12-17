# Agent Note: 角色資料模型（Profile、State、Delta、Snapshot）

Status: Implemented

相關：`.agents/notes/implemented/architecture/2026-12-13-character-state-container.md`（容器）、`.agents/notes/implemented/architecture/2026-12-15-schema-layer-consolidation.md`（命名）。

## Problem

角色的資料分散在設定文件與追蹤文件，兩邊的欄位重疊但名字不同。身體曾有三份定義，成人資料靠一個可以漏掉的 `adult_only` 旗標，Snapshot 只是一個概念而沒有可重現的定義。作者與 agent 無法判斷哪一份是真相、哪一份是推導。

## Decision

三層模型，只有兩份是持久化的真相。

- `Character.Profile`：canon。穩定的角色描述，以及 `init` 初始值。sections 是 `identity`（含 `species`）、`dramaturgy`、`psyche`、`voice`、`body`、`sexual`、`outfit`、`static_traits`、`wishes`、`relations`、`init`、`notes`。
- `Character.Delta`：一次變更，append-only。欄位是 `chapter`、`character_slug`、`state_action`、條目、理由與 `applied_effects`。`Character.DeltaLog` 是一整份變更文件。
- `Character.State`：當前值的快取，可由 Profile 與 Delta 重建。帶 `through_chapter` 與 `profile_revision`。

推導：

- `snapshotPerson(person, deltaLog, chapter, catalog)` 是純函式，回傳與 `Character.Profile` 相同鍵樹的值：Profile 當基線，依章節排序重播 Delta，套用 effects，最後重算 `chapter`、`age_at_chapter`、`is_adult`、`rank`。
- `is_adult` 只在 Snapshot 出現，永遠由該章年齡重算，不落地。
- `adult` 段落改名 `sexual`，移除 `adult_only`。年齡門檻在讀取時硬檢查，`story-sim` 與 `bible.js` 各有一道。
- `species` 屬身分，放在 `identity`。
- `outfit` 是穿著子類別，`init` 是初始值區塊。

## Alternatives considered

- 只保留一份 State，不存 Profile：失去 canon，無法重建。
- 每份文件各自存一份完整值：同一欄位要維護多處。
- 保留 `adult_only` 旗標：旗標可以漏，年齡檢查不能。

## Consequences

- 這是破壞性變更；目前沒有以 JSON 儲存的書。
- `profile_revision` 讓過期的 State 可以被偵測並重建，而不是增量修補。
- 尚未完成：tracking 家族合併（character＋character-state、knowledge＋secret、thread 三合一、timeline 改投影），見 `.agents/notes/proposed/architecture/2026-12-15-tracking-mirrors-kind.md`。
- `snapshot` 的 CLI 是 `node story-sim.js snapshot --states <dir> --changes <file> --chapter N [--json]`。

## Verification

```bash
pnpm test:story-sim
pnpm test:bible
```

2026-12-17 重跑結果：`pnpm test:story-sim` 153 pass、0 fail；`pnpm test:bible` 34 pass、0 fail。`pnpm verify` 未在本輪重跑。
