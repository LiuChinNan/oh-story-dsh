# antqueen-sub-knowledge-demo：knowledge report 讀的小型完整書

來源書：本 repo 的遷移副本 `scripts/demo-fixtures/story/蟻后的前夜/`。本子特性證明
`knowledge_report.js` 與 proposal 位址層只讀條目檔與主帳，不讀 `tracking/` 下任何
`.md`（`.md` 派生視圖已退役，書裡只剩逐章記錄）。
舊版「只有 tracking/ 整層」的切片已依製作人指示替換為一本完整的小型書；它同時要能
獨立通過 repo 的四項檢查器。

## 一、從來源書裁入（trimmed）

與 `../antqueen-sub-arc-trim/README.md` 第一節同：第009–013 章正文逐字；大綱兩檔只留
第 9–13 章的列；設定與 Review 帳本逐字複製；`tracking/` 取第 13 章底账。逐章記錄與
字數帳留全 13 章（最小健全超集：底账要求每章都有 delta）；主帳移除 `trigger_position`。

## 二、由 repo 工具產出（derived）

條目 JSON（`tracking/characters/`、`foreshadow/`、`timeline/`）全部由
`tracking_commit.js sync-views --apply` 重繪；
`settings/world/chronicle/YEAR_MON_DATE.json` 由 `settings-compile.js compile`；
新增條目 id 由 `mintXTag` 配發；F018 的 `status` 由 `sync-views` 依 ledger_status 正規化。

## 三、為熵新增（added）

本副本的五章（依長篇流程重做）是**改卡線**：模擬考掃描表上第七題出現重疊
記號，而卡沒交。五章各 reinterpret 一個場景框架——收卡的逐座點名（深夜的
點名簿）、重填答案卡的第三排座（第三排）、賣答案卡與掃描鉛筆的站前便利
商店、以四版測試卡校掃描閾值（量測）、站前浴場打烊前的洗髮椅（洗髮椅）。
第 9 章卡被壓下不交（F018 埋：那行為什麼有重疊記號；F019 埋：補卡的是誰）；
第 10 章重填兩次都讀得出，摸乳與吃乳在她數選項的間隙；第 11 章店員以手勢
證實有人夜裡搬卡——高度有，沒有臉（翻）；第 12 章查卡的來源換成測機器的
閾值，她承認見過那個人（換手）；第 13 章班導在浴場簽更正單、撕掉更正人欄
的預印名條——讀者看清補卡的是會長的手、簽單的是班導的手，卡的本人以為是
自己塗改（E025 揭示、F019 回收；F018 那行為什麼被補，留到第 14 章）。
五章各一筆 Intimacy.Record，以 mode=revision 交易提交。十個 beat＝五母
（埋／升／翻／換手／收）加五子（門檻，parent_id 掛母）。

這條線專為 knowledge 讀取層設計：讀者認知（E023 未揭示 → E024 部分線索
未揭示 → E025 已揭示）與角色認知分離——班導知道、主角與霧崎在第 13 章
知道、卡的本人到最後都不知道。與 `../antqueen-sub-arc-trim/README.md`
第三節同組的熵集：新角色 霧崎千夏、派系 放送部、世界觀 都市伝説，
事件 E023/E024/E025（第 9/11/13 章多章弧，E025 revealed），伏筆 F018（已埋）
／F019（已回收）。這些讓報告裡出現混合的揭示狀態與已兌現的伏筆，而不是
一片全 hidden。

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
測試 4 pass 0 fail（含反例：在暫存副本刪掉 `tracking/` 下全部 `.md`（逐章記錄），報告輸出必須逐字不變）。
