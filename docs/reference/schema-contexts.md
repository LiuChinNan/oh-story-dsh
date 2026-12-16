# Schema 的 Context 視圖

> 讀者是第一次接觸本專案的開發者與 Agent。這份文件說明蓋在 schema module 歸屬表之上的語意 context 視圖：context 是什麼、五個故事家族怎麼分、目前每個 context 含哪些 module、還留下哪些邊界問題。`$defs` 的歸屬規則見 `docs/DATA-CONTRACT.md` 第三節；kind 清單見 `docs/reference/kinds.md`。

## 一、context 不是第二個歸屬權威

- module 是 `$defs` 唯一的歸屬單位。目前有十個 module：kernel、document、character、social、world、simulation、intimacy、narrative、tracking、review。每個定義恰好一個 owner，登記在 `scripts/schema-modules.json`，由 `scripts/tests/module-ownership.test.mjs` 檢查。
- context 是語意邊界，只回答「這個概念在故事上屬於哪一類」。它不是 root class，不參與 schema 檔案的物理位置，也不是第二個歸屬權威。
- 唯一權威仍是 `scripts/schema-modules.json`。同一檔內的 `contexts` 區只是視圖；任何成員調整都先改 module 歸屬，再看 context 要不要跟著變。
- 視圖由 `scripts/tests/context-labels.test.mjs` 看守：每個 module 恰好屬於一個 context；跨兩個 context 的 module 必須拆開，不能標兩次名。`pnpm check:modules` 把這支與另兩支 module 測試一起執行。

## 二、五個故事家族

本專案的資料模型主軸是 R-18 長篇小說創作，context 按五個創作家族劃分：

- fiction：世界設定。角色、物種、派閥、地點、道具，故事裡「有什麼」。
- narrative：戲劇編劇與分鏡。卷計畫、章卡、分場、節拍，事情「怎麼發生」。
- simulation：CK3 式的特質、技能、事件詞彙與其效果。只借 CK3 的資料形狀，不引入遊戲引擎。
- intimacy：R-18 詞彙。同意、強度、敏感度、事後照護與成人門檻，是有硬界線的獨立家族。
- tracking：狀態、變化（delta）與投影。`Character.State`、Timeline、`context.md` 這類可重建視圖，不是第二份帳本。

Review 與 shared 是支援性 context，不屬於任何一個家族：

- review：candidate、accept、reject、accepted_pool 的帳本契約（見 `docs/DATA-CONTRACT.md` 第六節）。每個 kind 的每個段落都會走這條路，所以它跨家族存在。
- shared：kernel 與 document，被所有家族依賴的最底層。

## 三、目前的 context 成員

以下與 `scripts/schema-modules.json` 的 `contexts` 區逐字一致：

- fiction：character, social, world
- narrative：narrative
- simulation：simulation
- intimacy：intimacy
- tracking：tracking
- review：review
- shared：kernel, document

一個 module 只屬一個 context，邊界就是 module 邊界。world 只持世界設定實體：Place、Terrain、Senses、Species、Item、Calendar.Event、Month.Window 與四份世界目錄文件。追蹤記錄（Tracking.Header、Timeline、Settings.Log、Domain.Document）在 tracking；卷、章與分鏡段落（Volume.Plan、Volume.Slot、Chapter.Ref、Thread）在 narrative；候選與反向設定帳本（Candidate.Document、ReverseSettings.Draft）在 review。

## 四、留下的邊界問題

劃分已一對一，剩下的都是具體概念的待辦，不再是混合 module：

- `Beat.Rejection` 仍登記在 simulation module。節拍的否決是戲劇概念，語意上屬 narrative；尚未搬移，所以 context 視圖目前把它呈現成模擬詞彙。
- `Character.Profile` 仍複合 `Review`：`packages/knowledge/oh-story/shared/references/data/core.schema.json` 裡 `Character.Profile` 的 `sections.review` 是 `$ref`，指向 review module 的 `Review`。fiction 的角色卡直接組合 review 的帳本契約，保留或拆開都還沒有決定；動它之前要先確認 `scripts/tests/module-edges.test.mjs`（kernel 無外向邊、模組圖無環）仍然通過。
- 死類型未除：`Story.Document`、`Manuscript.Document` 仍由 document module 持有，`Domain.Document` 仍由 tracking module 持有，但已沒有任何 schema `$ref` 引用它們（只剩 `Story.Document` 內部引用 `Manuscript.Document`）。處理方向是刪除，不加相容層、不加存證標記；刪除尚未執行。

每項改動的步驟相同：先改 `scripts/schema-modules.json` 的 ownership，跑 `pnpm check:modules` 確認邊界仍合法，再同步 `contexts` 區。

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
    shared["shared（共用底層）<br/>kernel, document"]
```

一個 module 只出現在一個節點裡，圖上不再出現同一 module 兩次。
