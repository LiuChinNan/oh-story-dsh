# antqueen-sub-module-registry：registry 模組（目錄信封與 kind 分派）的小型完整書

來源書：本 repo 的遷移副本 `scripts/demo-fixtures/story/蟻后的前夜/`。底册與
`../antqueen-sub-arc-trim/` 相同（正文第 009–013 章、第 13 章底账、同一組熵集）。
本 fixture 的子特性是 **registry 模組**：`oh-story/module/registry/v1` 的
`Catalog.Document` union——一份目錄檔的形狀由它的 `kind` 決定，十二種 kind 各有
一個分支，錯一个 kind 就一個分支都不成立。目錄檔放在 `story-sim.js` 认得的書內
位置 `.story/story-sim/`（該工具把同名檔疊在內建預設上）。

## 一、從來源書裁入（trimmed）

- 底册全部，同 `../antqueen-sub-arc-trim/README.md` 第一節。本 fixture 沒有再裁任何一層。
- 內建目錄（skill 資產）不搬進書內：只放这本书自己要疊加的部分，
  `story-sim.js` 仍會疊在 `skills/story-long-write/references/data/story-sim/` 之上。

## 二、由 repo 工具產生（derived）

- `.story/story-sim/` 十二份目錄裡所有 x-tag 身分（places、items、factions）：
  `mintXTag("<kind>.id", slug)` 配發；兩個派系條目的 id 與設定層同一個 x-tag
  （`mintXTag("factions.id","student-council")` 就是 `settings/factions/student-council.json`
  的 id），不是兩套識別。
- 目錄的健全性由 `story-sim.js validate --book` 把關：本 fixture 實測
  `result: 0 error(s), 0 warning(s)`。它順便糾正了三處作者初稿的錯：
  `terrain` 必須在 CK3 地形詞表內（沒有 urban，室內場景一律取中性的 `plains`，
  真正的空間感放在 `attributes.atmosphere` 與 `senses`）、item 的 `category` 必須在
  詞表內（錄音帶是 `other`）、`opposite` 與 `grants_traits`／`grant_conditions`／
  `hierarchy`／`desires`／`event_tags` 必須指向同批目錄裡存在的條目。

## 三、為熵新增（added）

底册熵集之外，本 fixture 的目錄一層全部是作者撰寫、以本书第 9–13 章為背景的資料：

- 特質 4（上台不慌、夜行／晨型一對相反特質、看得出入神 `adult:ability`）
- 技能 2（觀察 1–2 級階梯、主持 1 級）、事件 2（加播一首歌的約定帶 `conditions`
  與兩個選項的效果、保健室的表格）、決策 1、欲望 2、尺度 1（`faction.broadcast_reach`）
- 派系 2（放送部含 `grant_conditions`、學生會帶 `demands`）、`settings/titles/*.json` 4 份 x-tag `Title` 正本（`tier`、`default_register`）、
  地點 3（放送室、第三排座位掛在二年三班教室下、二年三班教室）、種族 1（人類）、
  道具 2（練習帶的 `holder_id` 指向放送部的 x-tag、健康檢查表）、
  日曆 2（文化祭 fixed 11 月 3 日、期末考週 `window` 7–7 月）、
  親密 profile 2 加四軸（`adult_only: true`、`min_age: 18`）

## 計數（測試斷言）

目錄檔 12 份、每檔恰好命中 `Catalog.Document` 的一個分支；條目數 calendar 2、
decisions 1、desires 2、events 2、factions 2、intimacy-profiles 2（軸 4）、items 2、
places 3、scales 1、skills 2、species 1、traits 4。跨目錄參照全部解析得到：
`opposite`、`grants_traits`、`grant_conditions` 的鍵、
`related_traits`、`event_tags`、`desires`、`holder_id`（指向書內設定身分）、
`parent_id`（地點層級）、`month`/`window`。

## 指令與實測輸出（本 repo 根目錄）

```sh
node packages/knowledge/oh-story/skills/story-long-write/scripts/story-sim.js \
  validate --book scripts/demo-fixtures/story/antqueen-sub-module-registry
node packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js \
  check --project scripts/demo-fixtures/story/antqueen-sub-module-registry --strict
node packages/knowledge/oh-story/skills/story-long-write/scripts/book_lint.js \
  --project scripts/demo-fixtures/story/antqueen-sub-module-registry --strict --json
node packages/knowledge/oh-story/skills/story-long-write/scripts/settings-compile.js \
  check --book scripts/demo-fixtures/story/antqueen-sub-module-registry
node --test scripts/tests/demo-fixture-sub-module-registry.test.mjs
```

實測：`story-sim validate` exit 0、`result: 0 error(s), 0 warning(s)`；
`tracking_commit check --strict` exit 0 且零漂移；`book_lint` 0 error、9 warning
（N008×1、X003×8＝被裁掉的第 1–8 章）；`settings-compile check OK`；
測試 8 pass 0 fail。反例：把 traits 檔的 `kind` 改成 `skills` 或 `inventions`、
或把 `schema_version` 改成 2 → union 報錯且命中分支數 0；
把 desires 的 `related_traits`／`event_tags` 改成不存在的 id → `story-sim validate`
以「未知特質／未知事件標籤」失敗。

## 測試檔

`scripts/tests/demo-fixture-sub-module-registry.test.mjs`。

## 四、本輪重寫（2026-12-21，作者撰寫）

第 009–013 章不再是底册的章節，而是本具自己的五章連作：設定世界 → faction →
character → R-18 大綱（`outline/sequence-001.json`＋`outline/chapter-cuts.json`）→
正文 → tracking，六步照序做。R-18 一律白描（脫衣、摸乳、吃乳、插入、射精分章落地，
同意要一句問一句答，動作者全滿十八歲）。派生層一律由工具產生：
`tracking_commit.js sync-views --apply` 後原樣copy回本目錄，
`check --strict` 零警告零漂移。

### 故事線：登記簿上多了一個沒人申請的借閱者

舊書館的借閱簿多出兩行無人申請的借閱（第三排的《保健記錄》，無名條、無歸還日）。
第 9 章閉館點名發現第一行；第 10 章書架窄巷脫衣與摸乳；第 11 章第二行筆跡不同、買收回章、店後吃乳；
第 12 章以梯距與書背高量出「借的人不必爬梯」，插入與留在簿背的射精墨漬；
第 13 章洗髮椅前她認下借閱人就是自己，收回章由她自己落下。
本具最深的一層是 registry 的目錄與借用登記：借閱行、申請單、收回章都是可登記的物件，
第 13 章的收束以「登記—收回」的格式完成，而不是以告白完成。
