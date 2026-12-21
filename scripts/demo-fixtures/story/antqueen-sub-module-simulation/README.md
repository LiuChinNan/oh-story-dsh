# antqueen-sub-module-simulation：simulation 模組（特質、技能、事件、決策、欲望、尺度）的小型完整書

來源書：本 repo 的遷移副本 `scripts/demo-fixtures/story/蟻后的前夜/`。底册同
`../antqueen-sub-arc-trim/`，目錄層承接 `../antqueen-sub-module-rules/`
（rules 是這批目錄共用的效果與條件文法）。本子特性是 **simulation 模組**：
CK3 式的詞彙與其效果——`Trait`、`Skill`＋`Skill.Level` 階梯、`Sim.Event`＋選項、
`Decision`、`Desire`、`Scale`——加上讀取這批詞彙的 `tracking/personal/` 個人狀態。
斷言綁 `oh-story/module/simulation/v1`；投影由 repo 自己的工具驗
（`story-sim.js validate`／`check-state`／`effective`／`reconcile`）。

## 一、從來源書裁入（trimmed）

- 底册全部，同 `../antqueen-sub-arc-trim/README.md` 第一節。

## 二、由 repo 工具產生（derived）

- 派系 id `mintXTag("factions.id","broadcast-club")`，與設定層同一 x-tag。
- 三層目錄的跨檔一致性由 `story-sim.js validate --book` 把關，實測
  `result: 0 error(s), 0 warning(s)`。
- 個人狀態由 `story-sim.js check-state` 驗證（0 errors），再由
  `story-sim.js effective --states tracking/personal` 投影；測試斷言投影裡
  三位角色的名字與其靜態特質的顯示名（勤勉／耐心／沉穩）都出現——
  也就是「目錄解析成顯示名」这件事本身被斷言，不是只比對 exit code。
- `story-sim.js reconcile --book` 回報 `"ok": true`。

## 三、為熵新增（added，作者撰寫）

- 目錄（承接 rules fixture 的那一份）：特質 4（含互指的相反對 night-owl／early-riser）、
  技能 2（觀察 3 級、主持 1 級）、事件 2（皆帶 `conditions`，章節窗落在第 11–12 章）、
  決策 1（含 `requirements`、`cost.chapter`、`cooldown`）、欲望 2、尺度 2、派系 1。
- 三份個人狀態（承接 character fixture 的那一份，`sexual` 段落改由本書的設定卡同步）：
  abilities、靜態特質 4 條、動態條目、渴望、欲望（用內建目錄的 id）、
  三份之間互指的 relations、`through_chapter` 13。

## 計數（測試斷言）

traits 4、skills 2（等級 3＋1，連續且每級都寫出能力）、events 2（選項 3、
`weight≥1`、`chapter_min` 落在保留範圍、選項 id 不重複、兩條都帶條件）、
decisions 1、desires 2、scales 2（階梯 ≥3 格、值不重複）、個人狀態 3、
靜態特質 4 條。

## 指令與實測輸出（本 repo 根目錄）

```sh
node packages/knowledge/oh-story/skills/story-long-write/scripts/story-sim.js \
  validate --book scripts/demo-fixtures/story/antqueen-sub-module-simulation
node packages/knowledge/oh-story/skills/story-long-write/scripts/story-sim.js \
  check-state scripts/demo-fixtures/story/antqueen-sub-module-simulation/tracking/personal --json
node packages/knowledge/oh-story/skills/story-long-write/scripts/story-sim.js \
  effective --states scripts/demo-fixtures/story/antqueen-sub-module-simulation/tracking/personal
node packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js \
  check --project scripts/demo-fixtures/story/antqueen-sub-module-simulation --strict
node --test scripts/tests/demo-fixture-sub-module-simulation.test.mjs
```

實測：`validate` 0 error 0 warning；`check-state` errors 0；`effective` 列出三位角色
與其特质顯示名；`check --strict` exit 0 零漂移；`book_lint --strict` 0 error、
9 warning；測試 9 pass 0 fail。反例：個人狀態加一條不存在的特質 → `check-state`
非 0 並點名 `not-a-trait`；事件 `weight` 改 0 → `validate` 報 weight。

## 測試檔

`scripts/tests/demo-fixture-sub-module-simulation.test.mjs`。

## 四、本輪重寫（2026-12-21，作者撰寫）

第 009–013 章不再是底册的章節，而是本具自己的五章連作：設定世界 → faction →
character → R-18 大綱（`outline/sequence-001.json`＋`outline/chapter-cuts.json`）→
正文 → tracking，六步照序做。R-18 一律白描（脫衣、摸乳、吃乳、插入、射精分章落地，
同意要一句問一句答，動作者全滿十八歲）。派生層一律由工具產生：
`tracking_commit.js sync-views --apply` 後原樣copy回本目錄，
`check --strict` 零警告零漂移。

### 故事線：一次事件改寫三個狀態

共用辦公室的白板效果表末多出一行沒人讀過的效果，箭頭指向星期五。第 9 章點名與狀態卡初始化；
第 10 章第三排卡箱前換外衣、隔板下摸乳；第 11 章擲骰誤觸那行的格子，白山壓力減十由手不抖被證明、
店後吃乳；第 12 章以脈搏與計時器對表，插入時值由身體作證；
第 13 章星期五班導走進辦公室，逐行讀出，三張狀態卡一起翻面，洗髮椅前她的手做完他的射精。
本具最深的一層是 simulation 目錄與 `tracking/personal/`：效果行、擲序、狀態卡翻面都是
CK3 形狀的資料；`story-sim.js validate／check-state／effective／reconcile` 全綠。
（註：想把這三項變更真正落盤到個人狀態時，`story-sim.js replay --write` 會在寫入前崩潰，
詳見 2026-12-21 的決策筆記；本具因此不落 changes 區塊，`reconcile` 仍回報零漂移。）
