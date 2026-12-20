# antqueen-sub-knowledge-demo：knowledge report 讀的小型完整書

來源書：本 repo 的遷移副本 `scripts/demo-fixtures/story/蟻后的前夜/`。本子特性證明
`knowledge_report.js` 與 proposal 位址層只讀條目檔與主帳，不讀派生的 `.md` 視圖。
舊版「只有 tracking/ 整層」的切片已依製作人指示替換為一本完整的小型書；它同時要能
獨立通過 repo 的四項檢查器。

## 一、從來源書裁入（trimmed）

與 `../antqueen-sub-arc-trim/README.md` 第一節同：第009–013 章正文逐字；大綱兩檔只留
第 9–13 章的列；設定與 Review 帳本逐字複製；`tracking/` 取第 13 章底账。逐章記錄與
字數帳留全 13 章（最小健全超集：底账要求每章都有 delta）；主帳移除 `trigger_position`。

## 二、由 repo 工具產出（derived）

派生 `.md` 視圖全部由 `tracking_commit.js sync-views --apply` 重繪；
`settings/world/chronicle/YEAR_MON_DATE.json` 由 `settings-compile.js compile`；
新增條目 id 由 `mintXTag` 配發；F018 的 `status` 由 `sync-views` 依 ledger_status 正規化。

## 三、為熵新增（added）

與 `../antqueen-sub-arc-trim/README.md` 第三節同一組：新角色 霧崎千夏、派系 放送部、
世界觀 都市伝説，事件 E023/E024/E025（第 9/11/13 章多章弧，E025 revealed，reader
belief 在第 11 章就领先角色），伏筆 F018（已埋）/F019（已回收）。這些讓報告裡出現
混合的揭示狀態與已兌現的伏筆，而不是一片全 hidden。

## 熵值（測試斷言的計數）

報告在第 13 章：事實 19 筆（18 未揭示＋1 已揭示）、角色知識 7 位、其中 4 位帶自由文字
belief；proposal 位址層 `tracking-event` 19、`tracking-promise` 14、
`tracking-character-state` ≥7。

## 指令與實測輸出

```sh
node packages/knowledge/oh-story/skills/story-long-write/scripts/knowledge_report.js \
  --book scripts/demo-fixtures/story/antqueen-sub-knowledge-demo --chapter 13
node --test scripts/tests/demo-fixture-sub-knowledge-demo.test.mjs
```

實測：報告輸出「事实 19 筆」「讀者已知 1 筆，未知 18 筆」，四筆自由文字 belief
（`111526bb4fc393fa`、`4a230e02c58f020c`、`61c21acd7dd22d3d`、`d14a0345d6a41c15`）；
測試 4 pass 0 fail（含反例：在暫存副本刪掉全部 `.md` 視圖，報告輸出必須逐字不變）。
