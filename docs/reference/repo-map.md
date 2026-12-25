# Repo Map：名詞換算、分層與類別對照

> 讀者是第一次接觸本專案的開發者與 Agent。這份文件承接原本放在根 `AGENTS.md` 的架構細節，`AGENTS.md` 只留規則與指標。module 與 context 清單見 `docs/reference/schema-contexts.md`，kind 清單見 `docs/reference/kinds.md`。

## 一、名詞換算

這不是一個有 SQL 資料庫與 HTTP API 的服務。它的基底是：DSH 主機與插件 UI、`story-*` skills、書內 Markdown 正文、其餘一律 JSON 的書內產物、JSON Schema 契約，以及跑在 host workspace 的 scripts。所以通用架構題裡的每個名詞要換算：

- Database schema → 書內 JSON artifact schema 與 `core.schema.json` 的 `$defs`。
- API design → skill 的 input/output JSON 封套與 CLI script 參數（如 `story-sim.js snapshot`）。
- Caching → 可重建的 projection：`Character.State`、`Timeline`、`tracking/` 的條目 JSON、知識報告。追蹤狀態沒有 Markdown 視圖：人要讀就跑 `tracking_query.js context`。
- Scaling bottleneck → 不是 QPS，而是 context window 與每章要讀多少檔案。

我不會為了套模板而憑空生出資料庫或 Web API；那會是另一套系統。

## 二、架構摘要

分層:

1. **Host 層**：DSH Web 提供 agent、session、model、permission。這一層不屬於本 repo。
2. **Plugin 層**：`packages/dsh-plugin`，只加 Skills、Roles、專案檔案協定與工作台 UI；邊界由 `pnpm dsh:boundary` 看守。
3. **Skill 層**：`packages/knowledge/oh-story/skills/story-*`。每個 skill 是一個資料夾，含 `SKILL.md`、`references/`、可獨立執行的 scripts。
4. **契約層**：`shared/references/data/core.schema.json`（不分域的共用型別）＋ 十份 `*.module.schema.json`（帶領域 scope 的型別；`$defs` 歸屬見 `scripts/schema-modules.json`，由 `pnpm check:modules` 驗證），加上各 skill 的 thin 文件 schema（kind 檔只描述文件段落，用 `$ref` 指向 core 與 module）。這是全系統的型別權威；誰拥有哪個 `$defs` 只由歸屬表決定。`field-glossary.json` v3 在完整鍵路徑上記 `layer`、`domain`、`persona`、`realism`，由 `scripts/guide-word-atlas.mjs` 從歸屬表與 `persona-map.md` 推導，供 build-kit 與 API 圖消費。
5. **執行層**：`shared/scripts/`（56 支具名腳本，逐份登記在 `shared/manifest.json` 的 assets，由 `pnpm assets:check:shared` 驗證各 skill 副本一致；完整清單與各檔的 consumer 一律以該登記表為準，這裡只列代表性入口：`tracking_commit.js`、`json-schema.js`、`fs-safe.js`、`book_lint.js`、`layout.js`（組合根：名字的來源在同目錄的 `layout-shape.js`，把名字解析成路徑與設定的部分在 `layout-resolver.js`，兩者的出口由 `layout.js` 統一再匯出）、`x-tag.js`、`classify-change.mjs`、`decision.js`、`sim-core.js`、`trigger_log.js`、`wordcount_core.js`）與各 skill 的 script 副本；例如 `adult.js` 屬 `story-bible/scripts/`，不在 shared。
6. **資料層**：書目錄。章節正文是 Markdown；settings、tracking、catalog、candidate 都是 JSON。

資料流:

- **寫作**：作者需求 → skill → 大綱／細綱正本與切點表 → 正文 Markdown → 去 AI 味 → 落盤。
- **追蹤**：章節事件 → `Character.Delta` 或 `Settings.LogEntry` → `tracking_commit.js` 原子寫入 → `_tracking-state.json`（checkpoint：位置、修訂、帳簿與 `context` 段）與 `characters/`、`foreshadow/`、`timeline/`、`factions/`、`world/`、`religions/` 底下的條目 JSON → 人要讀時跑 `tracking_query.js context`；其「信仰與立場」由 `faith-projection.js` 就 common catalog、同 slug 書級 `settings/religions` 與活狀態 `tracking/religions` 做場景過濾與散文投影。舊的 `context.md`、`foreshadow.md`、`timeline/author-truth.md`、`timeline/reader-known.md` 等 Markdown 視圖已退役，提交器遇到就刪除。
- **模擬**：`catalog`（trait/skill/event/scale）＋ 角色 State → `story-sim` 解 effects → 更新 State 或排程。
- **設定**：章節內容 → `ReverseSettings.Draft` → 候選稿（`candidate` 文件，契約 `oh-story/candidate/v1`）→ accept/reject → 正式 settings 與 `accepted_pool`；被否決的候選保留原文與理由，下次生成前注入。
- **投影**：`Timeline` 由 settings log 聚合；`Character.State` 由 Profile 加 Delta 重播；`Snapshot-Vol%d-*` 是某個 subject 在卷邊界的 State。

## 三、小說類別對照

你要的類別清單對到哪裡:

- World Setting → 世界文件是 story-proposal 層的 `world` kind（`world.schema.json` 的 `World.Law`、`World.Cost`、`World.Mechanic`、`World.DramaticRole`、`World.Adult*`）；共用片段 `World.Fact`／`World.State` 在 `world.module.schema.json`。core 沒有 `World` root。
- Specics → `Species` 與 `Catalog.SpeciesDocument`（都在 `world.module.schema.json`，不在 core）＋ story-sim 的詞彙表 `story-long-write/references/data/story-sim/species.json`。
- Charactor → `Character.Profile`（canon）與 `Character.State`（投影），兩者在 `character.module.schema.json`。
- Faction → `Faction`＋`Faction.Role`／`StanceValue`／`State`（`social.module.schema.json`）；`grants_traits` 是 trait 來源，職位不再內嵌派系，改由 `settings/titles` 的 x-tag `Title` 承載。
- Religion／Faith／Rite → `Religion.Faith`、`Religion.Diction`、`Faith.StanceValue`、`Faith.Devotion`、`Faith.Weight`、`Faith.Scale`、`Faith.Entry`、`Character.Faith`、`Religion.Stance`、`Religion.Document`、`Tracking.Religion` 與 `Catalog.ReligionsDocument`（`social.module.schema.json`）＋ story-sim 的內建詞彙表 `story-long-write/references/data/story-sim/religions.json`；書級 `settings/religions/<slug>.json`（`settings-religion`）以 slug 覆寫 common catalog、同 slug 時書級勝且 id 書端重鑄，活狀態在 `tracking/religions/<x-tag>.json`（`tracking-religion`），教職持有只放 tracking 的 `offices`、不進 `Character.Faith`；rite 與 tenet 以 `rites`、`tenets` 散文清單標註，不另開 kind。
- Culture（敬語社會）／Diction → `Culture`、`Diction`、`Diction.Parameters` 與 `Culture.Document`／`Diction.Document`（`social.module.schema.json`）；關係級說話指南是 `Relation.Edge.speech` 的 `Relation.Speech`（`Speech.Voice`、`Speech.Turn`），個人嗓音層是 `Character.Pragmatics`（`Character.Profile.sections.pragmatics`）。
- Title（職稱／虛構／宗教頭銜）→ `Title`、`Title.Domain`、`Title.Register` 與 `Title.Document`（`social.module.schema.json`）；`settings/titles/<slug>.json`（`settings-title`）是單檔正本，`id` 是 x-tag，帶全域有序 `tier`、`default_register`（`keigo`／`plain`）與 `permits_endearment`，方向是別人對持有者，一人多頭銜取最高 tier。持有者來源是角色 `sections.title_ids` 與 `tracking/religions` 的 `offices`（宗教 title x-tag → 角色 x-tag）；X007 三選一 gate 在 `book-lint-rules-x.js` 的 `checkSpeechGate`。
- Items (Scene) → `Item` 與 `Place`（`world.module.schema.json`）。
- Outline-Volume%d → `Volume.Plan` 與 `Volume.Slot`（`narrative.module.schema.json`）；`Volume.Plan` 是事件排程，格數由排程決定，不寫死。
- Outline-Vol%d-Beat → `Beat`（`narrative.module.schema.json` 的共用片段）；core 沒有 beat 型別，只有 `Beat.Rejection` 也在 `narrative.module.schema.json`。
- Outline-Vol%d-Cut → `sequence`（`SequencePart`、`Sequence.Scene`，story-proposal 層的 `sequence`）；2026-12-16 決定 Cut 併入 Sequence，`volume-outline` 以 `sequence_ids` 引用，不再有獨立 Cut 型別。
- Outline-Vol%d-Chapter%d → 一章不是獨立 kind：那一章的規劃在 `chapter-cuts` 那一列（`chapter-cuts.schema.json`），場景與節拍在 `sequence` 的 `Sequence.Scene`／`Beat`；時間與章的引用是 `Chapter.Time`（core）／`Chapter.Ref`（`narrative.module.schema.json`）。2026-12-19 決定 `chapter-card` 刪除，不保留舊 kind。
- Snapshot-Vol%d-World／Character／Faction → 同一個 `snapshot` 型別（`snapshot.schema.json` 的 `Snapshot.StateEntry`），差別只在 `subject`（`world:main`、`faction:<id>`、`character:<id>`）；目前只有 Character 有可重建的 `Character.State` 投影，World 與 Faction 的 `state` 由各自 schema 解釋。
