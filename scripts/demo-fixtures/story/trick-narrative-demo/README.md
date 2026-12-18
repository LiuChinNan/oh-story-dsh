# 雙生館：詭計敘事的知識 fixture

這本書測「詭計敘事」能不能用現行的三層模型表達：作者知道真相、角色各知道一部分、讀者被餵了另一個版本。正文三章很短，重點在 `tracking/facts/` 與 `tracking/knowledge/`。

## 詭計

第二天夜館長已經死了。第三天夜沙耶看見的「館長」是養子冬吾假扮。第 2 章讀者被給了一個假事實（F003），真事實（F002）同時藏著；第 3 章兩條一起揭露。

## 檔案

- `tracking/facts/F001.json`：館長在第二天夜已死（真，讀者第 3 章才知道）。
- `tracking/facts/F002.json`：第三天夜現身的是冬吾（真，第 3 章才揭露）。
- `tracking/facts/F003.json`：第三天夜現身的是館長（假，第 2 章就給讀者）。
- `tracking/facts/F004.json`：遺體在鏡後（真，第 3 章）。
- `tracking/facts/F005.json`：地下室有兩把鑰匙（真，讀者始終不知道）。
- `tracking/facts/F006.json`：地下室鑰匙只有一把（假，第 1 章由千鶴說出）。
- `tracking/facts/F007.json`：館長是左撇子（真，第 1 章就給讀者）。
- `tracking/facts/F008.json`：第三天夜的來客用右手拿手杖（真，第 2 章給讀者）。
- `tracking/knowledge/B001..B013.json`：沙耶、冬吾、千鶴各自的認知邊。
- `outline/trick.md`：作者全知的詭計與公平線索清單，只在作者層。
- `outline/sequence-003.json`：第 3 章的場景計畫，含 `viewpoint_id`、`shows_fact_ids`、`withholds_fact_ids`。

## 怎麼跑

```text
node packages/knowledge/oh-story/skills/story-long-write/scripts/knowledge_report.js --book scripts/demo-fixtures/story/trick-narrative-demo --chapter 2
node packages/knowledge/oh-story/skills/story-long-write/scripts/knowledge_report.js --book scripts/demo-fixtures/story/trick-narrative-demo --chapter 3
node --test scripts/tests/trick-narrative-fixture.test.mjs
```

## 這本書「完成」的判準

- 詭計有一條假事實與一條真事實，兩者的讀者揭露時間不同。
- 至少一個角色相信假版本，另一個角色知道真相。
- 至少一條事實只有角色知道、讀者不知道。
- 至少一條事實只有讀者知道、角色不知道。
- 公平線索在揭露前出現在讀者層（F007 左撇子、F008 右手手杖、千鶴的兩把鑰匙）。
- 第 3 章之後，視角角色對真事實從未知變成懷疑，而不是直接全知。
- 報告的 `unresolved` 與 `conflicts` 都是空的。

以上六項都成立，除了最後一項之外，其餘由 `scripts/tests/trick-narrative-fixture.test.mjs` 鎖住；`unresolved` 與 `conflicts` 也在測試裡斷言為空。

## 第 2 章的實際輸出

```text
knowledge-report 雙生館 第2章
  事實 8 筆
  F001 — 館長在第二天夜已死（真相 true，第3章揭示，知道：character:冬吾）
  F002 — 第三天夜現身的是冬吾（真相 true，第3章揭示，知道：character:冬吾）
  F003 — 第三天夜現身的是館長（真相 false，第2章揭示，知道：character:冬吾、character:千鶴、character:沙耶）
  F004 — 館長的遺體在鏡後（真相 true，第3章揭示）
  F005 — 地下室有兩把鑰匙（真相 true，未揭示，知道：character:千鶴）
  F006 — 地下室的鑰匙只有一把（真相 false，第1章揭示，知道：character:冬吾、character:沙耶）
  F007 — 館長是左撇子（真相 true，第1章揭示，知道：character:千鶴）
  F008 — 第三天夜的來客用右手拿手杖（真相 true，第2章揭示）
  讀者已知 4 筆，未知 4 筆
  belief character:冬吾 → F001 knows（author:truth character:true reader:false）
  belief character:冬吾 → F002 knows（author:truth character:true reader:false）
  belief character:冬吾 → F003 believes_false（author:truth character:true reader:true）
  belief character:冬吾 → F006 believes_false（author:truth character:true reader:true）
  belief character:千鶴 → F003 believes_false（author:truth character:true reader:true）
  belief character:千鶴 → F005 knows（author:truth character:true reader:false）
  belief character:千鶴 → F007 knows（author:truth character:true reader:true）
  belief character:沙耶 → F003 believes_true（author:truth character:true reader:true）
  belief character:沙耶 → F006 believes_true（author:truth character:true reader:true）
```

## 第 3 章的實際輸出

```text
knowledge-report 雙生館 第3章
  事實 8 筆
  F001 — 館長在第二天夜已死（真相 true，第3章揭示，知道：character:冬吾、character:千鶴）
  F002 — 第三天夜現身的是冬吾（真相 true，第3章揭示，知道：character:冬吾、character:沙耶）
  F003 — 第三天夜現身的是館長（真相 false，第2章揭示，知道：character:冬吾、character:千鶴、character:沙耶）
  F004 — 館長的遺體在鏡後（真相 true，第3章揭示）
  F005 — 地下室有兩把鑰匙（真相 true，未揭示，知道：character:千鶴）
  F006 — 地下室的鑰匙只有一把（真相 false，第1章揭示，知道：character:冬吾、character:沙耶）
  F007 — 館長是左撇子（真相 true，第1章揭示，知道：character:千鶴）
  F008 — 第三天夜的來客用右手拿手杖（真相 true，第2章揭示）
  讀者已知 7 筆，未知 1 筆
  belief character:冬吾 → F001 knows（author:truth character:true reader:true）
  belief character:冬吾 → F002 knows（author:truth character:true reader:true）
  belief character:冬吾 → F003 believes_false（author:truth character:true reader:true）
  belief character:冬吾 → F006 believes_false（author:truth character:true reader:true）
  belief character:千鶴 → F001 suspects（author:truth character:true reader:true）
  belief character:千鶴 → F003 believes_false（author:truth character:true reader:true）
  belief character:千鶴 → F005 knows（author:truth character:true reader:false）
  belief character:千鶴 → F007 knows（author:truth character:true reader:true）
  belief character:沙耶 → F002 suspects（author:truth character:true reader:true）
  belief character:沙耶 → F003 believes_true（author:truth character:true reader:true）
  belief character:沙耶 → F006 believes_true（author:truth character:true reader:true）
```

## 場景投影：作者決定每場給讀者看什麼

`Sequence.Scene` 現在可寫 `shows_fact_ids` 與 `withholds_fact_ids`（`fact:<id>`）。它們是作者對「這一場只讓讀者看到 X」的意圖；`Fact.reader` 是已發生的展示。`sequence_view.js` 把兩者與視角角色的 belief 對帳：

```text
node packages/knowledge/oh-story/skills/story-long-write/scripts/sequence_view.js --book scripts/demo-fixtures/story/trick-narrative-demo --chapter 3
```

實際輸出：

```text
sequence-view 雙生館 第3章
  seq-scene-003-1 序1 視角 character:沙耶
    給讀者 F007 館長是左撇子（真相 true，讀者已知，視角 knows）
    給讀者 F008 第三天夜的來客用右手拿手杖（真相 true，讀者已知，視角 believes_true）
    藏 F005 地下室有兩把鑰匙（讀者還不知道）
    視角知道 F003 believes_true
    視角知道 F006 believes_true
    視角知道 F002 suspects
    視角知道 F007 knows
    視角知道 F008 believes_true
  seq-scene-003-2 序2 視角 character:沙耶
    給讀者 F001 館長在第二天夜已死（真相 true，讀者已知，視角 無 belief）
    給讀者 F004 館長的遺體在鏡後（真相 true，讀者已知，視角 無 belief）
    視角知道 F003 believes_true
    視角知道 F006 believes_true
    視角知道 F002 suspects
    視角知道 F007 knows
    視角知道 F008 believes_true
    落差 shown_but_viewpoint_unaware F001
    落差 shown_but_viewpoint_unaware F004
  seq-scene-003-3 序3 視角 character:冬吾
    給讀者 F002 第三天夜現身的是冬吾（真相 true，讀者已知，視角 knows）
    視角知道 F001 knows
    視角知道 F002 knows
    視角知道 F003 believes_false
    視角知道 F006 believes_false
```

第 2 場的兩個落差就是詭計本身：讀者已經看到館長死了、遺體在鏡後，視角沙耶還沒有這兩條 belief。它不是錯誤，是 dramatic irony；投影只標出來，不替作者決定。

投影的 gap 種類：`planned_but_not_revealed`（場景想給，但 `Fact.reader` 還沒揭露）、`shown_but_viewpoint_unaware`（讀者或場景知道，視角不知道）、`viewpoint_misled`（視角把假事實當真），`viewpoint_denies_truth`（視角否定真事實）、`withheld_but_already_revealed`（場景想藏，但讀者已經看過）。

三章的落差連起來就是詭計弧：

```text
第1章：viewpoint_misled F006（千鶴說只有一把鑰匙，沙耶相信）
第2章：viewpoint_misled F003（沙耶相信現身的是館長）
第3章：shown_but_viewpoint_unaware F001、F004（讀者已看到死亡與遺體，沙耶還沒有 belief）
```

已知限制：投影以章為單位，同一章內的事件順序無法分辨；若同一章先藏後給，會出現 `withheld_but_already_revealed` 的假陽性。

`--json` 另外輸出 `review_items`：每一條 gap 有穩定 `item_id`（場景、種類、事實）、`severity`（`error` 是計畫與追蹤矛盾、`warning` 是需確認、`info` 是可能故意的詭計或反諷）、`suggested_action` 與 `item_status: suggested`。`--proposal` 把尚未決定的 gap 轉成提案輸入，交給 `proposal.js create`，之後用 `proposal.js accept`／`reject` 決定；已接受或已否決的 gap 不會再被提出。

```text
node packages/knowledge/oh-story/skills/story-long-write/scripts/sequence_view.js --book <書目錄> --chapter 2 --proposal > /tmp/proposal-input.json
node packages/knowledge/oh-story/skills/story-proposal/scripts/proposal.js create --book <書目錄> --input /tmp/proposal-input.json
node packages/knowledge/oh-story/skills/story-proposal/scripts/proposal.js reject --book <書目錄> --id <提案 id> --reason "故意的詭計"
```

## 這份 fixture 證明模型能表達什麼

- 同一個事實的三種受眾可以不一致。第 2 章 F003 是 `{author: true, character: true, reader: true}` 但 `truth: false`；F002 是 `{author: true, character: true, reader: false}` 且 `truth: true`。詭計就是這兩個 triple 的差。
- 角色可以相信相反版本：沙耶對 F003 是 `believes_true`，冬吾與千鶴對同一條是 `believes_false`。
- 讀者可以只知道假版本：F003 讀者已知、F002 讀者未知，直到第 3 章。
- 角色可以先於讀者知道：F001 在第 2 章只有冬吾知道，讀者第 3 章才看到。
- 同一件事的真假兩面可以並存：F005 與 F006，讀者只被給了假的那條。
- 公平線索不需要新欄位：它就是一條讀者層已揭露的普通事實（F007、F008），關聯留給讀者推。
- 轉折後可以只給「懷疑」：沙耶第 3 章新增 F002 `suspects`，同時仍相信 F003，沒有假裝全知。

## 契約（已定）

- 角色：`Belief` 邊記 holder、fact、belief_state、learned_from、learned_at、confidence。角色之間相信什麼，是這一層的責任。
- 讀者：只記被展示了什麼。`Fact.truth` 固定真相，`reader.reveal_state`、`reveal_chapter`、`method` 記展示。不記讀者相信，不做 reader model。
- 真相：`Fact` 一份。真假由 `truth` 說，不由誰相信決定。

## 這個契約下刻意不做的事

- 不存讀者的相信或誤解；那是文字的效果，只有真讀者知道。
- 不 fold 一個 reader model；需要的話由 `shown` 的事實自行推。
- 不為更正加獨立欄位：第 3 章展示 F002 時，F003 的 `truth: false` 與後來的展示已經足以重建「先給假、再給真」。若作者要明示，再談 `retracts_fact_id`。

## 仍開放的一件事

`Belief` 一對 `(holder, fact)` 只有一條邊，只存現在狀態。沙耶第 3 章對 F002 的懷疑是新邊，不是對舊邊的修訂；如果她之後改變對 F003 的相信，只能覆寫，覆寫就丟掉第 2 章的歷史。歷史是否要進 ledger，或留在逐章記錄與 git，尚未決定。
