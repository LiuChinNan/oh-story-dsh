# Agent Note: story-sim 與 tracking state 的分工

Status: Implemented

相關：`.agents/notes/proposed/architecture/2026-12-13-character-state-container.md`。

## Problem

Oh Story 已經有一個定好的追蹤主帳 `_tracking-state.json`，story-sim 又有一套角色個人狀態 `tracking/personal/<slug>.json`。兩邊都可能記角色能力、關係與位置；若各自獨立更新，就是雙真相。

## What the tracking state records

- 書級：`schema_version`、`book_title`、`last_chapter`、`state_revision`。
- `context`：當前位置（卷、卷起始章、故事時間、場景）、長期約束、活躍角色名、連貫性風險、近三章摘要、下一章承諾。
- `character_snapshots`：每個核心角色截至當前章的摘要：身分、位置、當前目標、身心狀態、能力與資源、關鍵關係、已知資訊、未結事項。
- `foreshadow`：伏筆 id、狀態、埋設章與預計回收章。
- `timeline_events`：故事時間的事件，含客觀事實、讀者知道什麼、揭示狀態與揭示章。
- `wordcount_records`：每章字數。
- `tracking/records/ch-NNN.md`：逐章 delta 原文，是永久歷史。

## Proposal

不合併成一個檔案，而是明確分工：

- **tracking state**：書級與章級的權威紀錄。每章發生什麼、誰在哪、讀者知道什麼，以及永久歷史。
- **personal state**：角色層的完整現況（`static_traits`、`dynamic_traits`、`wishes`、`abilities`）。它是 projection，不是第二本帳。
- **推進來源是卷綱事件**：`plan apply --file <volume plan> --states tracking/personal` 把事件選項的 effects 套到該格 `cast` 的角色，格子標成 `applied`，重跑不重複套用。作者指定事件、選項與角色，程式只做確定性套用，不做回合模擬。
- 因此不把 `dynamic_trait_changes` 接進 `tracking_commit.js`；章節交易仍記摘要與歷史，personal 由卷綱事件推進。
- **快照加指標**：`character_snapshots.<name>` 記一個 `personal` slug，指向 `tracking/personal/<slug>.json`，需要細節時再去讀。
- **設定到狀態的投影**：`settings/characters/<id>.json` 是作者設定，`tracking/personal/<slug>.json` 是目前狀態。`story-sim.js derive --settings ... --states ...` 單向投影：缺檔時建立，已存在時只往上合併（補特質、技能、渴望，等級只升不降），冪等且先驗證後寫入。`plan brief` 再把角色引用到的派閥與場景屬性併進來，作為排卷綱的輸入。
- **對帳**：`story-sim.js reconcile --book <dir>` 讀逐章記錄的 `changes` 區塊，依章節重播，與 personal 現況比對，只報漂移，不改檔；`--strict` 有漂移才退出 1。

## Alternatives considered

- 把完整 `dynamic_traits` 陣列寫進 `_tracking-state.json`：不採。雙真相、檔案膨脹，且每章都要同步整份陣列。
- personal 當唯一真相、tracking 只留摘要：可行，但會讓書級歷史依賴個人檔案，失去逐章可回溯性。
- tracking 當唯一真相、personal 完全由它重建：最乾淨，但反轉現有「personal 只單向讀主帳」的規則，需要明確裁定。

## Risks

- `tracking_commit.js` 是主帳寫入器，任何 delta 欄位都要有嚴格驗證與冪等測試。
- `from`／`to` 的型別依 kind 不同（技能是等級，派閥身分是角色加 visibility），驗證器要按 kind 分派。
- 角色名與 personal slug 不一致時要有明確錯誤，不能猜。

## Verification

- 合法變更、未知角色、未知 kind、from/to 不合法、重複變更、重跑同章不重複寫入。
- `pnpm test:tracking-migrate`、`pnpm test:story-sim`、`pnpm verify`。
