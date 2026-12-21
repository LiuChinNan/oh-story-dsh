# Agent Note: tracking-XXX 與 XXX 同型

Status: Implemented

相關：`.agents/notes/implemented/architecture/2026-12-15-schema-naming-ledger.md`（同名欄位清單）、`.agents/notes/proposed/architecture/2026-12-15-scene-beat-norm-types.md`（共用型別）。

## Problem

製作人定下一條最高優先規則：`tracking-XXX` 類別必須與 `XXX` 類別一致。現在同一個概念在兩邊有不同名字與不同形狀。

- `character` 的 `relations` 在 `tracking-character` 叫 `relationships`，一個是 `Relationship` 物件，一個是字串陣列。
- `knowledge` 定義了 `Belief`，`tracking-knowledge` 卻自己重寫 `holder_id`、`fact_id`、`statement`、`belief_state`、`confidence` 等欄位。
- `tracking-relation` 記的是 `from`、`to`、`before`、`after`、`reason`、`chapter`，而 core 的 `RelationEdge` 記的是 `id`、`from`、`to`、`kind`、`note`、`attitude`。兩邊只有 `from`、`to` 同名。
- `tracking-timeline` 的 `entries` 與 core 的 `TimelineItem` 沒有共同的型別名。

同名同義卻不同形，讀者必須記得「這份文件裡它長這樣」。

## Proposal

規則（2026-12-19 決定採角色化組合，approach B）：每個 `tracking-XXX` 必須宣告角色（`state`、`view`、`change`、`log`），並以 `$ref` 引用 `XXX` 已定義的概念，不得複製欄位形狀。角色決定信封，概念本身共用。`tracking` 專有的帳本欄位可以保留，但必須用 `recorded_` 或 `_at_chapter` 後綴。

三個判斷問題，決定某一對要走「合併」（字面同型）還是「角色化」：

1. 同一交易邊界嗎？寫入其中一個，另一個必須在同一筆交易跟著變，就是同一個 aggregate，合併或改名。
2. 有消費端拿其中一個去驗證另一個嗎？例如從 State 投影出 View 再用 View 的 schema 驗證，就是兩個角色，不合併。
3. 差異是形狀還是職責？形狀差異（同名不同型）就改成 `$ref`；職責差異（帳本、投影、變更、日誌）就用角色命名區分，並把共用概念 `$ref` 綁回去。

### character（已落地 CurrentCore 共用，View 與 State 不合併）

- `tracking-character` 是 View：`sections` 以 `Character.CurrentCore` 組成（`identity`、`location`、`goal`、`state`、`abilities_resources`、`relationships`、`beliefs`、`open_threads`），只另加 `header` 與 `notes`。`Character.Current` 也 `allOf` 同一個 core 再加封閉。
- `tracking-character-state` 是 State，也是 View 的投影來源，不合併。它的數值欄位（`health`、`stress`、`resources`、`abilities`、`last_seen`）不屬於 `Character.Current`。
- 角色設定檔的 `identity` 等仍留在 `character` module；View 不是設定來源，也不是狀態來源。

### knowledge（已落地 BeliefCore 共用）

- `knowledge.BeliefCore` 是認知的欄位契約：`holder_id`、`fact_id`、`learned_at`、`learned_from`、`confidence`、`evidence_refs`、`belief_state`。它是 mixin，故意不封閉物件，所以 `Knowledge.Belief` 與 `tracking-knowledge.sections` 都能 `allOf` 它而不互相重抄形狀。
- `Knowledge.Belief` 加上 `required` 與 `unevaluatedProperties: false`；`tracking-knowledge.sections` 加上 `Fact`、`statement` 與 `unevaluatedProperties: false`。
- 在分支裡宣告任何封閉關鍵字（`additionalProperties` 或 `unevaluatedProperties`）都會讓外層的封閉失效，因此 mixin 只能用 `x-fragment` 標記自己是片段，不能帶封閉。
- `Reveal` 與 `FactEvent` 留在 `knowledge`，不下放到追蹤文件。

### relation（對抗性審查：不是變更紀錄）

實際資料推翻「`tracking-relation` 是 `RelationEdge` 的變更紀錄」這個前提：

- `proposal-tracking-views.js` 從角色視圖的 `sections.relationships`（字串）推出 `{ owner, summary }`，從個人狀態檔的 `relations` 原樣推出物件（測試用 `{ to: "jiang_chen", kind: "ally" }`）。同一個 kind 裝了兩種東西：自由文本摘要與結構化的邊，都不是 before／after 的變更列。
- `RelationEdge` 需要 `id`（`^rel-\d{4}$`）、`from`、`to`；個人關係物件只有 `to`、`kind`。
- 現行 `tracking-relation.schema.json` 的 `from`／`to`／`before`／`after`／`reason`／`chapter` 連生產者自己的輸出都接不住：`owner`、`summary`、`kind` 都會被 `additionalProperties: false` 拒絕。這是接線錯，不是命名問題。
- 因此不新增 `RelationChange`：它的欄位（`before`、`after`、`reason`、`recorded_at_chapter`）沒有任何來源資料支持，寫下去就是發明結構。

兩個選項：

- 選項 1（推薦，職責分離）：`tracking-relation` 只裝結構化邊，`sections` 以 `RelationEdge` 為基準（`from` 由擁有者補上，`id` 可選或由 slug 加序號推導）；角色視圖的自由文本關係移到 `notes` 或獨立的 note kind，不再冒充邊。
- 選項 2（最小改動）：保留兩種形狀，`sections` 用 `oneOf` 分別描述 `{ owner, summary }` 與個人關係物件。代價是一個 kind 兩種語意，違反 B 的「一個概念一個型別」。

決定（2026-12-19）：選項 1。`tracking-relation.sections` 直接 `$ref` `Relation.Edge`；個人關係由 producer 補上 `from`（`character:<id>`）、`to`（裸 slug 加上 `character:`）、`id`（`rel-NNNN`），只帶 `Relation.Edge` 宣告的欄位。角色視圖的字串關係不再輸出成 `tracking-relation`，它本來就留在 `tracking-character-state` 的 `relationships`，不另開 kind。

### timeline

- `tracking-timeline.sections.entries` 的項目是帶 id 的事件帳本列（`story_time`、`objective_fact`、`reader_belief`、`characters`、`first_recorded_chapter`、`updated_chapter`、`reveal_status`），與 `Timeline.Item`（聚合 settings log 的 `date`、`domain`、`event`、`effect`、`refs`）不是同一個概念。照 B 的原則不合併，只把角色（`log`）寫清楚。
- `header` 保留。

### state、context、record

沒有對應的非追蹤類別，維持現狀。若之後出現 `state`、`context`、`record` 的設定文件，再照同一規則對齊。

## 落地狀態

- `Thread` 片段已在 core：`summary`、`opened_at`、`due`。`tracking-promise` 與 `tracking-open-thread` 以 `allOf` 引用，`sections` 改用 `unevaluatedProperties`。
- `planted_at`／`payoff_at` 已統一成 `opened_at`／`due`；`tracking_commit.js` 的讀寫與示範資料同步。
- 決定（2026-12-19，製作人）：promise 與 open-thread 不合併，維持兩個 kind，繼續共用 `Thread`。共用欄位名已一致：`summary`、`opened_at`、`due`、`status`。
- 決定（2026-12-19，製作人）：兩個 status enum 不合併。對照：`planted`↔`open`、`paid`↔`closed`、`abandoned`↔`dropped`；`advanced` 是 promise 專有的推進態。先各自保留，補齊 open-thread 的 status 生產者再談。對照表已寫進 `Thread` 的 description。
- 已補資料：`proposal-tracking-views` 投影 open-thread 時帶 `status: "open"`，因為列出的本來就是還沒收的線。
- 已統一（2026-12-19）：主帳的章號欄位一律用 `_at_chapter` 後綴（`opened_at_chapter`、`planned_at_chapter`、`updated_at_chapter`、`first_recorded_at_chapter`），依 AGENTS.md 的帳本欄位命名規則。舊名只留在 `FORESHADOW_KEY_ALIASES` 的遷移別名裡，另外參考文件、presets、測試與 fixture 都同步成新名。

## 對抗性審查：character 與 character-state 不應合併

原本的提案是把 `tracking-character` 與 `tracking-character-state` 合成一個 State。實際檢查消費端後發現這是錯的：

- `tracking_project.js` 的用途就是從追蹤主帳的 `tracking-character-state` 投影出 `tracking/characters/<name>.json`，再用 `tracking-character` schema 驗證。
- `proposal.js` 也把 character snapshot 物化成 `tracking-character-state` 提案。
- `SKILL.md` 把這條投影寫成正式流程。

兩者是「帳本狀態」與「投影視圖」的關係，不是同一個東西的兩個名字。合併會拆掉投影。正確的命名調整是讓名字表達這個關係，例如 `tracking-character-state` 保留為 State，`tracking-character` 標成 View，而不是刪掉其中一個。

## Alternatives considered

- 字面相同：讓 `tracking-character` 變成完整的角色設定檔。不採，因為追蹤文件是逐章帳本，設定檔是作者宣告的基線，生命週期不同。
- 只改名字不改型別：`relationships` 改成 `relations` 但仍然是一個字串陣列。不採，因為名字對了、形狀仍錯，讀者還是會被誤導。
- 為每對建立新的中介型別：會多一層，且同一個概念有三個名字。

## Risks

- `tracking-character` 與 `character` 合併會動到 `tracking_commit.js`、`bible.js`、`proposal.js` 與大量測試。
- `RelationChange` 是新的磁碟格式；目前沒有書內 JSON 資料，所以不需要遷移，但舊 Markdown 轉換路徑要更新。
- `current_*` 前綴會讓追蹤文件更長；若 prompt 讀取成本是問題，可在輸出時只取需要的段落。
- 這條規則與 `adult` 合併提案有重疊：`CharacterAdult` 會同時出現在兩份文件，順序要先後說清楚。
