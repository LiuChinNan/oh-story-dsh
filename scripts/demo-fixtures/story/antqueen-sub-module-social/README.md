# antqueen-sub-module-social：social module 的完整小型書

來源書：本 repo 的遷移副本 `scripts/demo-fixtures/story/蟻后的前夜/`。範圍第 009–013 章，是一本
能獨立通過 repo 檢查器的小型完整書：正文、大綱、設定、追蹤、Review 帳本每一層都在。
本副本的子特性是 social 模組：派系目錄的職位階梯與授予條件、有執行者的派系規範、
兩端都能解析的關係圖，以及個人狀態裡的 Relation.Kind／Relation.Intimacy。

## 三類內容

- 裁入：第 009–013 章正文；大綱三層（Sequence 正本、ChapterCut 切點表、正文）只點名這五章；
  設定文件與 Review 帳本逐字；第 13 章底账。逐章記錄與字數帳保留 1–13 章，因為裁到 9–13 會讓
  `tracking_commit check --strict` 以缺第 1 章 delta 失敗，這是最小健全超集。

本副本的五章（依長篇流程重做）是**推薦線**：改選週出現一張沒簽名的推薦書，
推薦霧崎千夏出任自治役員候補。五章各 reinterpret 一個場景框架——座位重排的
座次表逐座點名（深夜的點名簿）、被規則移動的第三排姓名牌（第三排）、
助選罐箱上同款字迹的站前便利商店、會長執尺的體檢（量測）、演說前夜美髮室的
洗髮椅與黑髮族規（洗髮椅）。第 9 章他在保證欄簽名（F018 埋：會長為什麼推薦她；
F019 埋：推薦書是誰寫的）；第 10 章桌下摸乳與吃乳以一句『摸』成立；第 11 章
寄罐箱襯紙出現同款字迹，兩人都沒說破（翻）；第 12 章被推的人變成被量的人，
插入停在計票员的腳步裡（換手）；第 13 章會長親手把名冊改成「本人辞退」先署名，
承認推薦的字是她的（E025 揭示、F019 回收；「為什麼推薦」只說一半）。結尾是
名冊上一列兩個簽名——辞退由推薦人的手寫下。五章各一筆 Intimacy.Record，
以 mode=revision 交易提交。十個 beat＝五母（埋／升／翻／換手／收）加五子
（門檻，parent_id 掛母）。

- 工具衍生：`.story/reviews/**`、`settings/world/chronicle/**`、`settings/_index.json`
  （`bible.js index --apply` 產生）、`tracking/` 的條目 JSON（`characters/`、`foreshadow/`、
  `timeline/`），全部由 `bible.js`、`review.js`、
  `settings-compile.js`、`tracking_commit.js sync-views` 產生；三份 `tracking/personal` 的
  `profile_revision` 摘要是 `story-long-write/scripts/person-state.js` 的 `profileRevision`
  對最終角色卡算出的值。
- 為熵新增：底册的熵集同 `story/antqueen-sub-arc-trim`（角色霧崎千夏 `111526bb4fc393fa`、
  派系放送部 `ea4a85da1a6f122e`、世界觀都市伝説 `69fd286e592ef135`、事件 E023@9→E024@11→
  E025@13、伏筆 F018／F019，id 全部由 `mintXTag` 配發）。本副本另新增：
  `.story/story-sim/factions.json`（三個派系目錄條目，id 即設定檔的 x-tag；含 grant_conditions）、
  `settings/titles/*.json`（七份 x-tag `Title` 正本，帶全域有序 `tier`、`default_register`
  與 `grants_traits`／`demands`，角色卡以 `sections.title_ids` 持有）、四條帶 `enforced_by`／`cost`／`scope` 的
  派系規範（其中一條 `maturity: "adult"`，由別派系執行的一條是放送部的經費規則）、
  `settings/relationships.json`（六條 `rel-NNNN` 邊）、四張角色卡的 `sections.relations`。
  承接其他 sub-module fixture 的目錄與狀態：traits／skills 目錄承接
  `story/antqueen-sub-module-rules`，intimacy-profiles 承接 `story/antqueen-sub-module-intimacy`，
  三份個人狀態承接 `story/antqueen-sub-module-character`，本副本只在 relations 補上
  `kind` 與 `intimacy`。

## 這個 fixture 示範什麼

- `Title`（`settings/titles/<slug>.json`）：七份 x-tag 頭銜正本以全域有序 `tier` 排序，
  由 `default_register` 決定別人對持有者的敬格／平格；角色卡以 `sections.title_ids` 持有，
  高 tier 勝出，不再有派系內嵌的 `Faction.Title` 或 `hierarchy`。
- `grant_conditions`：三個派系都把效果與條件文法的 `all`／`any`／`not`／fact 比較用在授予條件上，
  條件引用的 trait／skill 全部解析到內建目錄或本副本疊加的目錄。
- `Norm`：新增規範都宣告 `scope`、`cost` 與 `enforced_by`（x-tag），成人規範用 `maturity`
  標出，不是第二個成人 gate。
- `Relation.Document`／`Relation.Edge`：`settings/relationships.json` 的六條邊兩端都解析到
  這本書的角色卡或派系設定檔；四張角色卡的 `sections.relations` 引用的正是這六條邊，
  `bible.js check` 的 `relation-edge-missing` 不響。
- `Relation.Kind`／`Relation.Intimacy`：個人狀態的 relations 帶關係種類；兩段關係帶
  親密程度、四軸數值、核心／反差／隱藏三層與 profile slug，全部由
  `story-sim.js check-state` 沿著本副本疊加的親密目錄解析。

## 如何驗證

從本 fixture 根目錄（`<repo>` 為 repo 根）：

```sh
node <repo>/packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js check --project . --strict
node <repo>/packages/knowledge/oh-story/skills/story-long-write/scripts/settings-compile.js check --book .
node <repo>/packages/knowledge/oh-story/skills/story-long-write/scripts/story-sim.js validate --book .
node <repo>/packages/knowledge/oh-story/skills/story-long-write/scripts/story-sim.js check-state tracking/personal --book .
node <repo>/packages/knowledge/oh-story/skills/story-bible/scripts/bible.js check --book .
node --test <repo>/scripts/tests/demo-fixture-sub-module-social.test.mjs
```

預期：tracking check 零漂移；settings-compile check OK；story-sim validate 0 error（只有
unused warning）；check-state 0 error；`bible.js check` 以 exit 1 結束，發現恰好是底册既有
的九筆 `name-mismatch`（來源書以 slug 為檔名、顯示名在 `identity.name`），本副本新增的
交叉引用零發現；測試 7 pass、0 fail。
