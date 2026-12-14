# Agent Note: Schema $defs 命名統一

Status: Implemented

## Problem

`core.schema.json` 有 121 個 `$defs`，同一類概念出現多套名字：

- 文件容器同時有 `*Doc` 與 `*Document` 後綴（`FactionsDoc` 對 `Faction`、`IntimacyDoc` 對 `RelationDocument`）。
- `CharacterPcr` 是未解釋的縮寫，實際欄位是 proactivity、capability、relatability。
- `CharacterFourStates` 用數量命名，四個狀態其實是體面、裂縫、失守、餘波。
- `SimId` 與 `Slug` 的 pattern 完全相同，是同一形狀的兩個名字。
- `Thread`、`Event`、`Date`、`Window` 過於泛用，和 tracking 的 open threads、`CalendarEvent`、時間線事件、`TimelineDate` 互相碰撞。
- `CharacterFourStates` 的 `after` 欄位沿用提案的「候選值」語意，描述是錯的。

## Decision

- 文件容器一律 `*Document`：`CalendarDoc` → `CalendarDocument`、`DesiresDoc` → `DesiresDocument`、`EventsDoc` → `EventsDocument`、`FactionsDoc` → `FactionsDocument`、`IntimacyDoc` → `IntimacyDocument`、`ItemsDoc` → `ItemsDocument`、`PlacesDoc` → `PlacesDocument`、`SkillsDoc` → `SkillsDocument`、`SpeciesDoc` → `SpeciesDocument`、`TraitsDoc` → `TraitsDocument`、`DecisionsDoc` → `DecisionsDocument`。
- 可讀性：`CharacterPcr` → `CharacterPresenceProfile`；`CharacterFourStates` → `CharacterComposureStates`，其中 `after` → `aftermath`。
- 泛用名收窄：`Thread` → `PromiseThread`、`Event` → `SimEvent`、`EventOption` → `SimEventOption`、`Date` → `IsoDate`、`Window` → `MonthWindow`。
- 同概念一名：`SimId` 併入 `Slug`，741 處引用改指 `Slug`，`SimId` 定義刪除；`Slug` 的說明改成同時涵蓋穩定 id 與檔名 slug。
- `$defs` 維持 PascalCase；kind 文件仍用 kebab-case；持久化欄位仍 snake_case。

## Alternatives considered

- 保留 `*Doc`：與較多的 `*Document` 不一致，讀者要多記一套。
- 把 `SimId` 留成 `Slug` 的別名：同一概念兩個名字，正是要消除的。
- 只改描述不改 `after`：同一個欄位名仍承載兩種語意。
- 一次重命名所有泛用名（含 `Ref`、`Target`、`Wish`、`Desire`）：它們是不同的表示或概念，改名需要產品判斷，不在這次機械批次。

## Consequences

- 19 份 `core.schema.json` 副本同步修改，雜湊一致；`assets:check:shared` 通過。
- `docs/api/index.html` 重新產生，`docs:api:check` 通過。
- `$id` 沒有改變，文件資料仍相容；只有直接引用舊 `$defs` 名稱的外部 schema 會失效。
- `Slug` 現在同時是角色 slug 與 story-sim 的穩定 id，說明已合併。

來源：這次的工作區變更。
