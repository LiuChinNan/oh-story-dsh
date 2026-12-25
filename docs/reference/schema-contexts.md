# Schema 的 Context 視圖

> 讀者是第一次接觸本專案的開發者與 Agent。這份文件說明蓋在 schema module 歸屬表之上的語意 context 視圖：context 是什麼、五個故事家族怎麼分、目前每個 context 含哪些 module、邊界怎麼被檢查。`$defs` 的歸屬規則見 `docs/DATA-CONTRACT.md` 第三節；kind 清單見 `docs/reference/kinds.md`。

## 一、context 不是第二個歸屬權威

- module 是 `core.schema.json` 內 `$defs` 唯一的歸屬單位。目前有十一個 module：kernel、registry、character、social、world、rules、simulation、intimacy、narrative、tracking、review。每個定義恰好一個 owner，登記在 `scripts/schema-modules.json`，由 `scripts/tests/module-ownership.test.mjs` 檢查；共 204 個 owned `$defs`。
- 其餘 95 個 kind 層 `$defs`（例如 `Sequence.Scene`、`ChapterCut`、`KnowledgeReport.BeliefEdge`）由各自 kind schema 持有，不進 module ownership；它們的 domain、persona 與 realism 一併由 `field-glossary.json` v3 與 `scripts/guide-word-atlas.mjs` 決定，主責由 `persona-map.md` 唯一指定。
- context 是語意邊界，只回答「這個概念在故事上屬於哪一類」。它不是 root class，不參與 schema 檔案的物理位置，也不是第二個歸屬權威。
- 唯一權威仍是 `scripts/schema-modules.json`。同一檔內的 `contexts` 區只是視圖；任何成員調整都先改 module 歸屬，再看 context 要不要跟著變。
- 視圖由 `scripts/tests/context-labels.test.mjs` 看守：每個 module 恰好屬於一個 context；跨兩個 context 的 module 必須拆開，不能標兩次名。`pnpm check:modules` 把這支與另兩支 module 測試一起執行。

## 二、五個故事家族

本專案的資料模型主軸是 R-18 長篇小說創作，context 按五個創作家族劃分：

- fiction：世界設定。角色、物種、派閥、地點、道具，故事裡「有什麼」。
- narrative：戲劇編劇與分鏡。卷計畫、細綱正本與切點表、分場、節拍，事情「怎麼發生」。
- simulation：CK3 式的特質、技能、事件詞彙與其效果。只借 CK3 的資料形狀，不引入遊戲引擎。
- intimacy：R-18 詞彙。同意、強度、敏感度、事後照護與成人門檻，是有硬界線的獨立家族。`Adult.Gate` 是書級宣告，不是場景層的 gate；場景記錄（`Sequence.Scene.intimate_plan` 的計畫層）不重複年齡檢查，也不產生 warning；記錄層 `Intimacy.Record` 不另開文件，它是 tracking 章記錄（`tracking-record.schema.json`）的 `intimate` attribute（章卡已刪除後改挂在那裡）。
- tracking：狀態、變化（delta）與投影。`Character.State`、Timeline 與 `characters/`、`foreshadow/`、`timeline/`、`factions/`、`world/`、`religions/` 的條目 JSON 這類可重建投影，不是第二份帳本；條目檔由主帳重繪（`sync-views --apply`），人要讀就跑 `tracking_query.js context`。

Review 與 shared 是支援性 context，不屬於任何一個家族：

- review：candidate、decision、accept、reject、accepted_pool 的帳本契約（見 `docs/DATA-CONTRACT.md` 第六節）。決定以候選 slug 為鍵存在 `decisions`，accepted 與 rejected 是它的視圖。每個 kind 的每個段落都會走這條路，所以它跨家族存在。
- shared：kernel、registry 與 rules，被所有家族依賴的最底層。rules 是套用效果（effects）與條件（conditions）的文法，供角色歷史、事件選項與世界條件共用。

## 三、目前的 context 成員

以下與 `scripts/schema-modules.json` 的 `contexts` 區逐字一致：

- fiction：character, social, world
- narrative：narrative
- simulation：simulation
- intimacy：intimacy
- tracking：tracking
- review：review
- shared：kernel, registry, rules

一個 module 只屬一個 context，邊界就是 module 邊界。social 持關係圖與文化規範：`Relation.Edge`、`Relation.Speech`、`Speech.Voice`、`Speech.Turn`（關係級說話指南）、`Relation.Politics`、`Faction`、`Norm`、信仰 catalog 與宗教／信仰生命週期（`Faith.StanceValue`、`Faith.Devotion`、`Faith.Weight`、`Faith.Scale`、`Faith.Entry`、`Character.Faith`、`Religion.Faith`、`Religion.Diction`、`Religion.Stance`、`Religion.Document`、`Tracking.Religion`、`Catalog.ReligionsDocument`），以及文化與說話方式的實體 `Culture`、`Diction`、`Diction.Parameters` 和兩份設定文件 `Culture.Document`、`Diction.Document`，加上頭銜 x-tag 實體 `Title`、`Title.Domain`、`Title.Register` 與設定文件 `Title.Document`（`settings/titles`）。character 持角色設定：`Character.Profile`（`sections.title_ids` 指向持有的 title x-tag）、`Character.Identity`（含 `culture`）、`Character.Voice`、`Character.Pragmatics`（個人嗓音層）、`Character.State` 與 `Character.Body` 的靜態體表檢查表（`Character.Hair`、`Character.Eyes`、`Character.Face`、`Character.Build`、`Character.Breasts`、`Character.BreastDetail`、`Character.NippleDetail`、`Character.AreolaDetail`、`Character.PelvicRegion`、`Character.LabiaMajora`、`Character.LabiaMinora`、`Character.ClitorisDetail`、`Character.AnusDetail` 與共用 `Character.Pigment`、`Character.Symmetry`、`Character.SizeGrade`）。world 只持世界設定實體：`Place`、`Terrain`、`Senses`、`Species`、`Item`、`Calendar.Event`、`Month.Window`、世界片段 `World.Fact`／`World.State`，與四份世界目錄文件（`Catalog.SpeciesDocument`、`Catalog.ItemsDocument`、`Catalog.PlacesDocument`、`Catalog.CalendarDocument`）。rules 是套用效果與條件的共同文法，由角色歷史、事件選項與世界條件共用，因此掛在 shared context；simulation 只能引用它，不能反過來依賴 simulation。追蹤記錄（`Tracking.Header`、`Timeline`、`Timeline.Item`、`Settings.Log`、`Settings.LogEntry`）在 tracking（`Domain.Document` 已在 2026-12-17 當作死類型刪除，不要再引用）；卷、章與分鏡段落（`Volume.Plan`、`Volume.Slot`、`Chapter.Ref`、`Beat`、`Beat.Dramaturgy`、`Beat.Intent`、`Beat.Intimacy`、`Beat.Perspective`、`Beat.Rejection`、`Beat.RevealMove`、`Thread`）在 narrative；候選、決定與反向設定帳本（`Candidate`、`Review.Decision`、`RawInput`、`ReverseSettings.Draft`）在 review。kernel 持跨家族共用的身分與小片段（`XTagId`、`Ref`、`Slug`、`Status`、`StoryboardStamp`、`TimeSpan`）。

## 四、邊界現況

劃分已一對一，目前沒有未決的 module 邊界。`Review` 已從內嵌段落改成獨立主帳：設定文件只存 `review_id`，`Snapshot` 在卷邊界內嵌唯讀副本。module 依賴由 `scripts/tests/module-edges.test.mjs` 檢查（kernel 無外向邊、character 無直連 simulation 的邊、模組圖無環）；歸屬由 `scripts/tests/module-ownership.test.mjs` 檢查；context 由 `scripts/tests/context-labels.test.mjs` 檢查。

要改歸屬時：先改 `scripts/schema-modules.json` 的 ownership，跑 `pnpm check:modules` 確認邊界仍合法，再同步 `contexts` 區。

## 五、context 總覽圖

下圖每個節點是一個 context，節點標籤列出它的 module。只畫成員關係，不畫 module 層依賴邊；模組依賴由 `scripts/tests/module-edges.test.mjs` 檢查，不在這裡重畫。

```mermaid
flowchart TB
    fiction["fiction（世界設定）<br/>character, social, world"]
    narrative["narrative（編劇與分鏡）<br/>narrative"]
    simulation["simulation（模擬詞彙）<br/>simulation"]
    intimacy["intimacy（R-18）<br/>intimacy"]
    tracking["tracking（狀態與投影）<br/>tracking"]
    review["review（候選帳本）<br/>review"]
    shared["shared（共用底層）<br/>kernel, registry, rules"]
```

一個 module 只出現在一個節點裡，圖上不再出現同一 module 兩次。
