# Agent Note: AEL 規格記錄狀態是可重建的投影

Status: Implemented

## Problem

`profile_revision`、`through_chapter` 與 `snapshotPerson` 讓個人狀態成為可重建的投影，但 `.ael/system.k` 沒有記錄這條架構不變量，`ael check --strict --depth` 因此無法把程式與規格綁在一起。

## Decision

- 新增 invariant `state_is_a_rebuildable_projection`：個人狀態帶 `through_chapter` 與 `profile_revision`；指紋不符就從 Profile 與章節排序的 Delta 重建，不增量修補。
- `shared_craft_scripts` 的 `preserves` 加入這條 invariant，這是 `ael check` 要求的所有者宣告。
- `ael lock` 因 `tracking-commit-views` 測試新增而重新鎖定一個 verifier。
- `package.json` 新增 `test:ael`，內容是 `ael check --strict --depth`。

## Consequences

`ael diff` 摘要：沒有結構性斷裂；語意變更只有 `component.shared_craft_scripts.preserves` 增加一條；鎖定變更只有 `invariant.tracking_views_script_owned` 的 verifier 重新鎖定。

`.ael/` 依規格是唯讀，變更要由架構師在接受後以 `git -c ael.architect=true commit` 或 `ael check --yes` 落地。目前變更仍在 working tree，尚未接受。

## Verification

```bash
ael check --strict --depth   # 接受前會因 .ael/ 唯讀規則失敗
pnpm test:ael
```
