# Agent Note: Story Sim 移植（CK3 式角色追蹤）

Status: Proposed

## Problem

Oh Story 目前有追蹤協議（狀態卡、伏筆、時間線、讀者認知），但沒有「角色個人狀態」這一層：技能、欲望、性欲類型、好感關係、事件歷史都沒有固定資料契約。Novel Studio 已經有一整套候選稿→定稿、反推設定與中英 key 正規化，值得移植；同時我們要一套輕量的 CK3 式事件／特質／技能／決策模型，讓 AI 排劇情時有方向、不會偏，但不成為互動遊戲引擎。

## Proposal

- 資料模型放在 `packages/knowledge/oh-story/skills/story-long-write/references/data/story-sim/`，一律 JSON，英文 id、中文顯示名。
- 角色狀態檔放在專案的 `tracking/personal/<slug>.json`，每位角色一份；`tracking/_tracking-state.json` 仍是主帳，個人狀態是補充層，不回寫主帳。
- `scripts/story-sim.js` 提供：`validate`（資料模型交叉引用檢查）、`check-state`（角色狀態檔檢查）、`catalog`（列出可用 id）、`npc`（種子化隨機 NPC）、`plan init/regen/edit/show`（一卷 12 格事件排程，可保留指定格重排）。
- CK3 只作為鍵名與機制概念的參考，不引入遊戲資料庫，也不做勝負判定或回合模擬；數值只影響排序與提示。
- 既定時間事件（校園祭、文化祭、修學旅行、卒業旅行、期末考）與可選時間事件（約會、社團活動、全國比賽）分開；行事曆事件有固定月份或可排窗口。
- 性欲類型只描述心理傾向與四軸（感官、交換、禁忌、展演），不描述行為；所有涉及親密的角色必須年滿十八歲，由 linter 硬擋。
- 美德與惡行（七美德、七惡行）作為 core traits 匯入，與既有人格特質並存。
- `story-long-write` 的契約要有入口：SKILL.md 指向 `references/story-sim.md`，`tracking/personal/` 列進 artifact-layout，個人狀態只單向讀 `_tracking-state.json`。
- 後續移植來源：候選稿→定稿（Novel Studio `studio/project.py:810` accept、`:829` discard、`studio/pipeline.py:630`、`studio/native.py` `_save_candidate`）、反推設定（`studio/reverse.py`）、preset 結構與 key 正規化（`studio/presets/structures/`、`studio/fmkeys.py`、`studio/jsonkeys.py`、`studio/datakeys.py`）。

## 參考來源

- 來源專案：`/Users/cnliu/project_cn/github.ai.novel.novel-studio`（Python，約 55k 行）。
- 目標專案：`/Users/cnliu/project_cn/github.work.dsh.oh-story-dsh`。
- Joern 安裝在 `/Users/cnliu/bin/joern/joern-cli`；`--language python` 會失敗，要用 `pythonsrc`。CPG 是暫存產物，可重跑：
  `joern-parse --language pythonsrc -o <out>/cpg.bin /Users/cnliu/project_cn/github.ai.novel.novel-studio`
- CK3 遊戲資料只在 `/Volumes/GameISO_2/SteamGame/CK3/Base/game/**` 作鍵名參考，不複製、不 vendor。
- 世界觀概念來源：`/Users/cnliu/project_cn/github.work.novel.antqueen_2029/wiki-root/raw/蟻后的前夜/設定/world/concept/` 與 `設定/core_skill/`；只取結構（時間層、生效/失效、四軸、三層個性），不重製原文。

## 待辦與 TDD 清單

已完成並有測試（`pnpm test:story-sim`，17 項）：

1. 資料模型與 linter：`validate`、`check-state`、交叉引用、成年門檻。
2. NPC 產生器：同 seed 同結果、產生結果可通過 `check-state`、未成年不給三圍與性欲類型。
3. 卷綱排程：12 格、保留指定格只重排其他格、固定時間事件不得錯月、章節必須遞增、事件不重複。
4. `plan edit`：固定時間事件自動帶入月份、換事件時清除舊評分。
5. 事件歷史的 `ageMin`：未成年不得記錄成人事件。
6. 寫入紀律：`plan regen`/`plan edit` 驗證失敗時不寫檔。
7. schema 漂移測試：required 清單與 `validatePersonState` 一致，NPC 產生的欄位都在 schema。
8. 把 `test:story-sim` 納入 `pnpm verify`。
9. 把 story-sim 接進 `story-long-write/SKILL.md` 與 references（`references/story-sim.md`、artifact-layout 的 `tracking/personal/`）。

待做（依序，一項一個 commit）：

10. 個人狀態與 `_tracking-state.json` 的單向邊界：目錄模式在名冊缺少角色時給 warning。
11. 卷綱月序：`start-month` 存進 plan，`validatePlan` 才能檢查跨格月序；保留格在起始月改變時要重驗。
12. 候選稿→定稿：移植 `candidate.js`（save/list/accept/discard、備份、追蹤回寫），測試涵蓋定稿後正文變更且候選消失。
13. 反推設定：移植 `reverse-settings.js`（plan/ingest/apply/status、草稿與正式分離、合併策略、備份）。
14. preset 結構與 key 對照：8 個結構範本轉 JSON，fmkeys/jsonkeys/datakeys 轉 JSON 並接上 linter。
15. 資產與專案資料 linter 合併成單一入口，納入 `pnpm verify`。
16. 每一項完成後跑對應測試，再進行下一個 commit。

## Risks

- 範圍很大，容易同時改動太多檔案；必須一項一項做，每項一個 commit。
- 個人狀態與 `_tracking-state.json` 可能形成雙真相來源；目前只允許個人狀態單向讀取主帳。
- 性欲與外貌欄位有年齡風險；所有相關欄位都由 `adult-only` 檢查硬擋，不能只靠提示詞。
- Oh Story 的 skill 資產是 Markdown 契約，全面改成 JSON 會破壞載入；只做分層混合。

## Verification

- `node packages/knowledge/oh-story/skills/story-long-write/scripts/story-sim.js validate` 應為 0 error。
- `node .../story-sim.js npc --seed 7 --age 18` 通過 `check-state`。
- `plan regen --keep 1,3,5` 後被保留的格子內容不變。
- `pnpm test:story-sim` 全綠。
- 最終跑 `pnpm verify`。
