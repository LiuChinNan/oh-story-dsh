# antqueen-sub-module-rules：rules 模組（效果與條件的共同文法）的小型完整書

來源書：本 repo 的遷移副本 `scripts/demo-fixtures/story/蟻后的前夜/`。底册同
`../antqueen-sub-arc-trim/`。本子特性的主體不在書本層而在目錄層：`rules` 是
角色歷史、事件選項與世界條件共用的**效果（effects）與條件（conditions）文法**，
所以本 fixture 在 `.story/story-sim/`（`story-sim.js` 疊在內建預設上的書內位置）
放一組把這條文法每一種形状都用滿的目錄。斷言綁 `oh-story/module/rules/v1`。

## 一、從來源書裁入（trimmed）

- 底册全部，同 `../antqueen-sub-arc-trim/README.md` 第一節。

## 二、由 repo 工具產生（derived）

- 派系 id 由 `mintXTag("factions.id","broadcast-club")` 配發，與設定層同一 x-tag。
- 目錄的語意一致性由 `story-sim.js validate --book` 把關，實測
  `result: 0 error(s), 0 warning(s)`。它擋下過作者初稿的四類錯：
  不支援的條件鍵、不存在的尺度／特質、`faction:` 效果只開 `.influence`、
  grant fact 的頭必須是 `age|health|stress|species|skill|trait|faction-role`。

## 三、為熵新增（added，作者撰寫）

- 事件 2（把練習帶播出／表格被重新檢查）：`conditions` 用滿 `traits_all`、
  `traits_any`、`traits_none`、`skills_min`、`state_min`、`state_max`、
  `chapter_min`、`age_min`、`tracking`、`expr`；`expr` 是三層 grant 樹
  （any→all→not→predicate）。選項 `effects` 示範全部十種鍵名空間
  （`stress`、`health`、`ability:`、`trait:`、`skill:`、`relation:`、
  `faction:<id>.influence`、`event:`、`step:`、`world:<主題>.costs|institutions`）
  與四種值形状（整數、`{chance,min,max}`、`{op:"set",amount}`、`{op:"add",value}`）。
- 決策 1：`requirements` 另用 `characters_min`／`relations_min`，`cost`、`cooldown`。
- 尺度 2（`faction.broadcast_reach` 四格、`faction.notice_pressure` 三格）、
  特質 4（含 `night-owl`／`early-riser` 相反對）、技能 2（3 級與 1 級階梯）、
  欲望 2、派系 1（`grant_conditions` 的鍵必須在 `grants_traits`）。
- 比較運算子七種全用：`eq`、`ne`、`gt`、`gte`、`lt`、`in`、`exists`。

## 發現（被本 fixture 驗出來的不一致）

契約文字說世界觀效果可帶 `chance`，`story-sim` 的檢查也接受，但把
`{op:"add", value:"…", chance:40}` 放進 `Effect.Value` 的 `oneOf` 時，
它同時命中 `Effect.Chanced` 與 `Effect.World` 兩條分支，union 判定不成立
（同一個值直接對 `Effect.World` 驗證則通過）。本 fixture 的世界觀效果因此
不帶 `chance`，測試把「片段本身接受、放進 union 就不行」寫成兩條會翻紅的斷言。

## 計數（測試斷言）

目錄 7 份：events 2（選項 3）、decisions 1、traits 4、skills 2（等級 3＋1）、
scales 2、desires 2、factions 1。效果條目 4 組、條件條目 4 組；
grant 樹深度 ≥3；條件鍵 10 種全出現；比較運算 7 種全出現；
尺度值不重複且階梯 ≥3 格；技能等級從 1 連續。

## 指令與實測輸出（本 repo 根目錄）

```sh
node packages/knowledge/oh-story/skills/story-long-write/scripts/story-sim.js \
  validate --book scripts/demo-fixtures/story/antqueen-sub-module-rules
node packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js \
  check --project scripts/demo-fixtures/story/antqueen-sub-module-rules --strict
node packages/knowledge/oh-story/skills/story-long-write/scripts/book_lint.js \
  --project scripts/demo-fixtures/story/antqueen-sub-module-rules --strict --json
node --test scripts/tests/demo-fixture-sub-module-rules.test.mjs
```

實測：`story-sim validate` exit 0（0 error 0 warning）；`check --strict` exit 0 零漂移；
`book_lint` 0 error、9 warning（N008×1、X003×8）；測試 6 pass 0 fail。
反例：未知的 `step:` 尺度、`traits_all` 指向不存在的特質、未知的條件鍵
→ 工具分別報「未知尺度／traits_all 指向不存在的特質／未知條件」；
schema 端拒絕 `op:"between"`、空的 `all: []`、`chance:101`、`op:"multiply"`、
`State.Targets` 的 120、負的 `skills_min`。

## 測試檔

`scripts/tests/demo-fixture-sub-module-rules.test.mjs`。

## 四、本輪重寫（2026-12-21，作者撰寫）

第 009–013 章不再是底册的章節，而是本具自己的五章連作：設定世界 → faction →
character → R-18 大綱（`outline/sequence-001.json`＋`outline/chapter-cuts.json`）→
正文 → tracking，六步照序做。R-18 一律白描（脫衣、摸乳、吃乳、插入、射精分章落地，
同意要一句問一句答，動作者全滿十八歲）。派生層一律由工具產生：
`tracking_commit.js sync-views --apply` 後原樣copy回本目錄，
`check --strict` 零警告零漂移。

### 故事線：規則的例外是誰寫的

班級杯。裁判筑波發現規則手冊有一條被從內頁貼起來的條款。第 9 章點名與資格逐條過、哨子停在貼紙上；
第 10 章第三排邊界進球與護膝檢查到乳；第 11 章無申訴的醫療暫停依被貼條款成立、結果翻轉，
器材室唸出附錄C第二條的條號後吃乳；第 12 章以計時器與哨子量換手，插入停在門把轉動之前；
第 13 章洗髮椅前她親手撕開，第十四條之三全文讀出並公示，她的手做完他的射精。
本具最深的一層是 rules 的 Effect／Condition 文法：所有親密都以條號、期限與例外被准許，
「被貼住的條款等於不存在，直到有人撕開並讀出」是本具的世界法。
