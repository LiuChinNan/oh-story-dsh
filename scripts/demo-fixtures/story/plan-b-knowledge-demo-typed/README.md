# 鏡匣（typed）：Plan B 的型別化對照書

這是 `plan-b-knowledge-demo` 的「改版後」版本，用來審查同一個問題換成型別化寫法之後長什麼樣。兩本書共用同一份故事設定、大綱與正文；差別只在 tracking 層。

舊版保留自由文字（`beliefs: ["館長只是失蹤"]`），是現行契約的忠實呈現。這一版把知識拆成三種型別：

- `tracking-fact`：真相層。一個事實一份文件，命題、真假、事實關於誰、讀者何時知道。
- `tracking-knowledge`：角色認知層。一條邊，鍵是 `(holder_id, fact_id)`，記認知程度、來源、時間、信心。
- `reveal`：不落盤的投影。給定 holder 與 fact，回傳 `{author, character, reader}`。

作者永遠看得到真相，所以 `author` 是常數，只出現在投影裡，不寫進任何文件。`reader` 只存在 `Fact` 上一次，不隨 holder 複製。`character` 由 `Belief` 邊是否存在與其 `belief_state` 決定。

## 目錄

- `tracking/facts/F001..F005.json`：真相層。F001 館長已死、F002 第二把鑰匙、F003 鏡子會吞人（假傳聞）、F004 館長只是離家（假說法）、F005 遺囑上的死亡日期（只有讀者知道）。
- `tracking/knowledge/B001..B008.json`：正常的 belief 邊。
- `tracking/knowledge/B009.json`：缺 `holder_id`，故意壞掉。
- `tracking/knowledge/B010.json`：指向不存在的事實 `F999`，故意懸空。
- `tracking/secret/S001.json`：秘密帳本只留 `fact_id` 與處置狀態；持有者與被隱瞞者是 belief 邊，不在這裡重複。
- `tracking/personal/3f9a1c2b7d4e5f60.json`：個人狀態，`secrets` 說「她其實已經讀過遺囑」，但 belief 帳本沒有明里對 F005 的邊。
- `tracking/characters/{明里,黑川,白石}.json`：角色條目，刻意不含任何知識欄位。

## 怎麼跑

```text
node packages/knowledge/oh-story/skills/story-long-write/scripts/knowledge_report.js --book scripts/demo-fixtures/story/plan-b-knowledge-demo-typed --chapter 3
node packages/knowledge/oh-story/skills/story-long-write/scripts/knowledge_report.js --book scripts/demo-fixtures/story/plan-b-knowledge-demo-typed --chapter 2
```

第 2 章的輸出會少掉第 3 章才發生的 F001 讀者揭露。

## 第 3 章的實際輸出

```text
knowledge-report 鏡匣（typed） 第3章
  事實 5 筆
  F001 — 館長已死（真相 true，第3章揭示，知道：character:白石、character:黑川、faction:鏡館）
  F002 — 地下室有第二把鑰匙（真相 true，未揭示，知道：character:白石、character:黑川）
  F003 — 鏡子會吞人（真相 false，第1章揭示，知道：character:明里）
  F004 — 館長只是離家（真相 false，未揭示，知道：character:明里、character:黑川）
  F005 — 遺囑上的死亡日期是第三天（真相 true，第3章揭示）
  讀者已知 3 筆，未知 2 筆
  belief character:明里 → F003 believes_true（author:truth character:true reader:true）
  belief character:明里 → F004 believes_true（author:truth character:true reader:false）
  belief character:白石 → F001 suspects（author:truth character:true reader:true）
  belief character:白石 → F002 knows（author:truth character:true reader:false）
  belief character:黑川 → F001 knows（author:truth character:true reader:true）
  belief character:黑川 → F002 knows（author:truth character:true reader:false）
  belief character:黑川 → F004 believes_false（author:truth character:true reader:false）
  belief faction:鏡館 → F001 suspects（author:truth character:true reader:true）
  未歸戶 knowledge/B009.json.holder_id 缺少持有者：
  未歸戶 knowledge/B010.json.fact_id 指向不存在的事實 F999：F999
```


## 四個要看的 reveal 組合

- 明里 × F001：`{author: true, character: false, reader: true}`。讀者已經知道館長死了，明里還以為只是失蹤。這就是「只讓 reader 知道」。
- 白石 × F002：`{author: true, character: true, reader: false}`。角色知道第二把鑰匙，讀者不知道。懸疑。
- 明里 × F003：`{author: true, character: true, reader: true}`。三方都有資訊，但明里相信的是假版本（`truth: false` 加 `believes_true`）。
- 明里 × F005：`{author: true, character: false, reader: true}`，但 `personal.secrets` 說她讀過遺囑。這是兩份文件互相矛盾，投影不能替它們決定誰對。

## 對抗性審查：這一版還沒解決的事

- `personal.secrets` 仍是自由文字，而 belief 與 `tracking-secret` 已用 `<kind>:<id>` 的 Ref；個人狀態的那一份還沒統一。
- 「不知道」用邊的缺席表示，等於預設 `unaware`。若要區分「從未聽過」與「聽過但否認」，必須有一條明確的 `unaware` 邊，否則缺席承載兩種意思。
- `character: true` 只表示「有看法」，不表示「相信為真」。`believes_false` 也算 true；真假方向在 `belief_state`。
- 認知是時間性的。查第 N 章時，`learned_at.chapter > N` 的邊不能算知道；沒有 `learned_at` 的邊目前視為一直有效，那是預設，不是事實。
- `reader` 是全局的，所以只能有一份。如果有人把 `reader` 寫進 belief 邊，就回到每個 holder 複製一份讀者狀態的老問題。
- 事實 id 沒有命名空間：`F001` 與世界觀的 `world:鏡館:W001` 是兩種 id 形狀。若要跨層引用，一律用 `Ref`（`fact:F001`）。
- `B009` 與 `B010` 證明投影必須把壞資料列進 `unresolved`，不能靜默跳過，也不能猜。

## 這一版刻意沒有做的事

- 沒有把 timeline 的 `reader` 欄位刪掉：`writer-prompt-assembly.js` 仍消費它，報告先把兩邊的矛盾列出來。
- 沒有刪掉角色的自由文字 `beliefs`：`proposal.js` 的 address 層仍用它合成 `tracking-knowledge` 目標。
- 沒有寫 migration：舊書只在匯入時一次性轉換。
- 沒有登記到 `scripts/demo-fixtures/sources.json`；這本書是手寫的示範，不從任何上游複製。

production 的 `knowledge_report.js` 現在也會讀 `tracking/facts/` 與 `tracking/knowledge/`，並對每條邊輸出 `author`／`character`／`reader` 三欄。剩下的切片是刪掉 timeline reader 與自由文字 beliefs、把讀者層搬到 Fact，最後寫一次性 migration。
