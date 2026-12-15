# Agent Note: Catalog 實體 id 轉成 x-tag

Status: Implemented

相關：`.agents/notes/implemented/architecture/2026-12-14-x-tag-identity-consolidation.md`、`.agents/notes/implemented/architecture/2026-12-15-schema-naming-audit.md`（舊筆記說「不把所有 id 改成 x_tag_id」，本筆記依 2026-12-15 製作人指示反轉）。

## Problem

身分制度只做了一半。`XTagId` 存在，但 catalog 實體（派閥、場景、道具）的 `id` 還是可讀 slug，引用端也混用 `target_slug` 與 `target_id`。同一個欄位有時指 slug、有時指 x-tag，讀者無法從名字判斷，程式也無法統一驗證。製作人要求「catalog 實體 id 轉成 x-tag，完成身分制度，並確保 `xx_id` 是 x-tag、`xx_slug` 是 slug」。

## Decision

- 實體（角色、派閥、場景、道具、文件、章節）的 `id` 是 x-tag，另有 `slug` 作可讀 handle、檔名與顯示名。
- 詞彙（特質、技能、慾望、親密 profile、事件模板、物種）的 `id` 是 slug。
- 欄位名照身分命名：`*_id` 指向實體，`*_slug` 指向詞彙。例如 `faction-role.target_id`、`job.employer_id`、`place.parent_id`、`place-entry.target_id`、`relation.target_character_slug`、`skill-entry.target_slug`。
- x-tag 由 `mintXTag(keyPath, slug)` 產生：種子 `<JSON key path>$<slug>`，MD5 前 16 位小寫十六進位；撞號以 `#2`、`#3` 重鑄。`mintUniqueXTag` 負責撞號檢查。
- 內建 catalog 的派閥、場景、道具都已帶 `id`（x-tag）與 `slug`；場景的 `parent_id`、道具的 `holder_id`／`owner_id` 都指向 x-tag。
- 提示詞與 Markdown 顯示一律用 `name` 或 `slug`，不直接顯示十六進位；解析由程式做。

## Alternatives considered

- 只改 schema 不改內建 catalog：資料與契約會不一致，驗證器無法通過。
- 所有名詞（含特質、技能）都改 x-tag：詞彙是可重用字典，改成十六進位會讓提示詞不可讀，且每次新增詞彙都要配發身分。
- 保留 `target_slug` 並用註解說明它是 x-tag：名字會說謊，正是這次要修的問題。

## Consequences

- 這是破壞性變更；目前沒有以 JSON 儲存的書，Markdown 到 JSON 的遷移工具仍以最新版本為目標。
- 角色相關的引用（關係、cast、變更清單）目前仍是 slug，因為 `tracking/personal` 以角色 slug 為檔名；下一批再決定是否同時存 `character_id`。
- 內建 catalog 的 id 變成十六進位，作者面要靠 `slug` 與 `name` 閱讀。
- 舊筆記的「不做」清單已被本筆記取代。

## Verification

```bash
pnpm test:story-sim
pnpm test:schema-consistency
pnpm verify
```
