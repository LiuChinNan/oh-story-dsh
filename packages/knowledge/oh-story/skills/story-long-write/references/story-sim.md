# 角色個人狀態與事件排程（story-sim）

> 輕量的 CK3 式模型：只給 AI 方向與排序，不做回合模擬，也不做勝負判定。數值只影響提示與排序。

## 什麼時候用

- 定角色、生 NPC，要設個性、技能、欲望、性欲類型時。
- 排卷綱、安排行事曆事件（校園祭、文化祭、修學旅行、卒業旅行、期末考、約會、社團活動、全國比賽）時。
- 寫作前要確認角色狀態、關係好感度或事件歷史是否合法時。

## 檔案位置

- 資料模型：`{skill 根}/references/data/story-sim/`（traits、skills、events、decisions、desires、intimacy-profiles、calendar、clubs、person-state.schema.json）。
- 角色狀態：`tracking/personal/<slug>.json`，一個角色一份。
- 卷綱：作者指定的 JSON 檔，建議 `outline/volume-{NNN}.events.json`。
- `tracking/_tracking-state.json` 仍是主帳；個人狀態只單向讀主帳，不回寫。

## 命令

```bash
node {skill 根}/scripts/story-sim.js validate
node {skill 根}/scripts/story-sim.js check-state tracking/personal/
node {skill 根}/scripts/story-sim.js catalog
node {skill 根}/scripts/story-sim.js npc --seed 7 --age 18 --out tracking/personal/npc-7.json
node {skill 根}/scripts/story-sim.js plan init --out outline/volume-001.events.json --volume 1
node {skill 根}/scripts/story-sim.js plan regen --file outline/volume-001.events.json --keep 1,3,5 --states tracking/personal --start-month 9
node {skill 根}/scripts/story-sim.js plan edit --file outline/volume-001.events.json --slot 6 --event cal-school-festival
node {skill 根}/scripts/story-sim.js plan show --file outline/volume-001.events.json
```

## 資料模型

- traits：人格特質，含七美德與七惡行；互為相反的特質不能並存。
- skills：能力值 0..100。
- desires：欲望強度 0..100；事件的標籤會與欲望的 eventTags 對分。
- intimacy：性欲類型，含四軸（感官、交換、禁忌、展演）與三層（核心、反差、隱藏）；只描述心理傾向，不描述行為。
- calendar：固定時間事件（校園祭 10 月、文化祭 11 月、修學旅行 5 月、卒業旅行 6 月、期末考 1 月）與可選時間事件（約會、社團活動、全國比賽，各有可排窗口）。
- clubs：社團；events／decisions：事件與決策；relations：`target` 加 `attitude`（-100..100）的好感度。

## 成年門檻（硬規則）

- 角色未滿 18 歲時，不得有三圍（measurements）、性欲類型（intimacy）或成人事件（事件宣告 `ageMin`）。
- 由 linter 硬擋，不只靠提示詞；寫到相關欄位前先跑 `check-state`。

## 卷綱排程

1. `plan init` 建立 12 格。
2. `plan regen --keep 1,3,5` 只重排其他格，被保留的格子內容不變。
3. `plan edit --slot 6 --event ...` 單格修改；固定時間事件會自動帶入月份，換事件會清掉舊評分。
4. `plan show` 檢視。驗證會擋固定事件錯月、事件重複與章節倒退。
5. 驗證失敗的計畫不會寫檔。

## 驗證

`pnpm test:story-sim`（node:test）。

`node {skill 根}/scripts/story-lint.js --book <書目錄>` 一次檢查資料模型、角色狀態、卷綱、候選稿與反推草稿（`pnpm test:story-lint` 測它）。
