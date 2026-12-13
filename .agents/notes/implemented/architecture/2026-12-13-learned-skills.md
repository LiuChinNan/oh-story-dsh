# Agent Note: 學習型技能（level 與效果階梯）

Status: Proposed

## Problem

story-sim 的 `skills` 原本是 0..100 的數值表（`default`／`min`／`max`），`abilities` 又借了 CK3 的六項技能鍵名，兩邊有 martial／intrigue／learning 同名。數值技能說不出「他學會了什麼」，也無法表現作者指定升級或新學技能。

## Proposal

- catalog `skills.json` 的每一項改成 `{id, name, group, description?, levels: [{level, effect}]}`；`group` 是 social／combat／knowledge／survival，只用來篩選，`skill:<id>` 仍是效果鍵的寫法；`level` 從 1 起連續遞增，`effect` 是一句話的效果描述。
- 角色狀態的 `skills` 改成陣列 `[{kind: skill, id, level, since_chapter?, note?}]`；`level` 必須是該技能 catalog 有的等級。
- `since_chapter` 為 0 代表開場自帶，>= 1 代表在該章學會；升級由作者改 `level` 並更新 `since_chapter`，不做自動模擬。
- 角色另有 `wishes`（`{target_kind, id, level?, why?, priority?}`）：具體渴望的特質或技能等級，排大綱時先讀現在有什麼，再讀渴望什麼。
- `abilities` 保留 CK3 六項天賦；與 `skills` 同名時以 `abilities.<id>`／`skills.<id>` 區分（2026-12-13 製作人裁定：只加前綴不改名）。

## Alternatives considered

- 合併成一軸：改動太大，且天賦與後天訓練是不同概念。
- 只留數值技能：說不出等級效果，作者也無法指定升級。

## Risks

- 舊的 person-state `skills` 是物件，`migrateKeys` 只改鍵名不改形狀；舊資料需要人工轉成陣列。
- events／traits 的 `skill:<id>` 效果仍以 catalog id 為準，不受等級影響。

## Verification

- `pnpm test:story-sim`：catalog 等級階梯、角色等級必須存在、NPC 產生通過驗證、abilities 與 skills 同名互不覆蓋。
