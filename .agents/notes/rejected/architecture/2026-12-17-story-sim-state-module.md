# Agent Note: story-sim 依能力拆 module

Status: Rejected

## Problem

`story-sim.js` 有 3795 行，`module.exports` 超過四十項，同一個檔案同時擁有 catalog 載入、schema 驗證、person state、delta 重播、volume plan、NPC 生成、brief 生成與 CLI。它是一個人一改就要重讀全部的 god module，我們這幾輪抓到的 remove bug 也在裡面。

## Decision

依能力拆，不依技術層拆：

- `story-sim-catalog.js`：catalog 檔案、分層、合併、驗證。
- `story-sim-state.js`：`ADULT_MINIMUM_AGE`、`replayChanges`、`snapshotPerson`、`previewChanges`、`validatePersonState`。
- `story-sim-plan.js`：volume plan 與 slot 的 seed／regen／edit／accept／reject。
- `story-sim-npc.js`：`generateNpc` 與成人術語過濾。
- `story-sim-brief.js`：`buildBrief`。
- `story-sim.js`：CLI 與參數解析。

第一個 slice 是 state，因為所有 fixture 都會走到它，而且現有 151 個行為測試是安全網。

## Alternatives considered

- 只拆 helper、不拆能力：檔案還是 god module，只是多幾個 import。
- 依技術層拆成 model／service／cli：會把同一個能力的驗證與重播分到不同檔案，改一個規則要開三個檔。
- 直接重寫：沒有必要，行為已被測試釘住。

## Outcome

2026-12-17 的依賴圖量測否決了 state slice 的直接抽取。要讓 `story-sim-state.js` 不反向 import `story-sim.js`，必須同時搬 8 個具名 helper 與十多個常數：`isObject`、`isInt`、`entryTarget`、`collect`、`isAdultTerm`、`validateBody`、`formatReport`、`traitMap`、`diffPerson`、`personRank`、`personGrantFacts`、`factionTitleOf`，加上 `ID_RE`、`SLUG_RE`、`PERSON_REQUIRED_FIELDS`、`AWARENESSES`、`VISIBILITIES`、`DYNAMIC_TRAIT_KINDS`、`FACTION_ROLES`、`STUDENT_STAGES`、`RELATION_KINDS`、`ALLIANCE_KINDS`、`CHANGE_ACTIONS`。這超過「最多三個 helper」的停損線，會搬約 650 行，而且 `story-sim.js` 仍會是 2500 行以上。

兩個可能的下一步都需要新的 bounded spec：先抽 shared base（`story-sim-error.js`、`story-sim-shared.js`）再抽 state，或接受在 state module 內重複微 predicate。這一輪不選任何一個。

## Risks

- state 依賴 `SimError` 與 catalog 形狀；若 extraction 需要搬超過三個 helper 或造成循環，就停止並先畫依賴圖。
- 測試若繼續從 `story-sim.js` 取 moved exports，會變成相容層；必須改 import 到新 module。
- 3795 行的檔案一次拆完 diff 太大；一次一個 slice，每個 slice 全綠才 commit。
