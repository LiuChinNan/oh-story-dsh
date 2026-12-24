# Agent Note: 用劇本學、CK3 與 STE100 命名設定欄位

Status: Implemented

## Problem

六個 undecided 段落（character 的 identity／dramaturgy／relations／arc，world 的 laws，premise 的 benchmarks，prose-style 的 rhythm）不是沒有資料，而是沒有穩定的欄位名。要一次把名字定下來，並分清哪些是可抽取、哪些是作者撰寫、哪些是量測而來的。

## Naming rule

- **劇本學**決定概念：want、need、obstacle、stakes、turn、reveal、arc、beat、tenor、deixis。
- **CK3** 決定資料語法：id 加 catalog、純量地圖、封閉 enum、關聯以 id 指向。
- **STE100** 決定字面：短、具體、名詞短語、一個概念一個詞、不用 `data`／`info`／`value`／`manager`。

## Decision

2026-12-23 對照現行 schema 的裁定；本節取代原提案（被取代的欄位清單逐字存於 git 歷史）。相關歸屬決定見 `.agents/notes/implemented/architecture/2026-12-22-domain-profile-ownership.md`。

- 已落地：`voice.deixis` 進 `Character.Voice`；`role` 進 `Character.Dramaturgy`，frontmatter 的 `role` 是投影。
- 已改位置：`tenor` 在 `core.Narration.tenor`，不在 voice；它是人際距離，屬關係與敘述層。
- 已有其他 owner，不再新增：`clan_id` 由 `FactionRoleEntry.target_id` 擁有；`rank_id` 由 `Faction.Title` 擁有，地位差派生不儲存；`school_status` 由 `StudentEntry` 擁有。
- 已被 `2026-12-22-domain-profile-ownership` 取代並裁定不做：`archetype`（標籤，無驗證分支）、`voice.stance`（同字已有政治與散文兩義）、`modality`（逐句而非角色屬性）、內嵌的 `arc`（beat 屬大綱）。
- 已定：`aliases` 只由 frontmatter 擁有，identity 不加；`arc` 不存欄位，從 `character_changes` 與 `Character.State.history` 派生。

## Verification

以 `codebase-memory-mcp` 圖譜（generation `2026-12-24T10:03:39Z`）與現行 schema 核對：`character.module.schema.json` 的 `Character.Dramaturgy`（202–222）、`deixis`（333–347）、`FactionRoleEntry`（1299–1333）、`StudentEntry`（1334–1374）；`core.schema.json` 的 `Narration.tenor`（388–403）；`frontmatter/character.json` 的 `role`（11）。`archetype` 與 `modality` 不在 character schema。

## Risks

- 欄位變多，作者可能只填幾個；required 只放真的要有的。
- 中文標題與英文欄位名會漂移；以 `field-glossary.json` 與 `migration-map.json` 為對照，`pnpm audit:naming` 提供 collision／synonym／plural／banned／identity 報告，逐組裁定見 `2026-12-22-remaining-schema-name-collisions.md`。
- 日後若要改 `title`／`rank` 的詞，會動到多個 kind；以既有 glossary 與命名清單管理，不另建第二份登錄。

來源：`github.work.wenyi/state` 的 `analysis.json`；`github.work.novel.antqueen_2029` 的角色卡、概念檔規格、文風；CK3 `common/`；本 repo 的 `migration-map.json`。
