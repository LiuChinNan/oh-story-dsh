# Agent Note: tracking-XXX 與 XXX 同型

Status: Proposed

相關：`.agents/notes/implemented/architecture/2026-12-15-schema-naming-ledger.md`（同名欄位清單）、`.agents/notes/proposed/architecture/2026-12-15-scene-beat-norm-types.md`（共用型別）。

## Problem

製作人定下一條最高優先規則：`tracking-XXX` 類別必須與 `XXX` 類別一致。現在同一個概念在兩邊有不同名字與不同形狀。

- `character` 的 `relations` 在 `tracking-character` 叫 `relationships`，一個是 `Relationship` 物件，一個是字串陣列。
- `knowledge` 定義了 `Belief`，`tracking-knowledge` 卻自己重寫 `holder_id`、`fact_id`、`statement`、`belief_state`、`confidence` 等欄位。
- `tracking-relation` 記的是 `from`、`to`、`before`、`after`、`reason`、`chapter`，而 core 的 `RelationEdge` 記的是 `id`、`from`、`to`、`kind`、`note`、`attitude`。兩邊只有 `from`、`to` 同名。
- `tracking-timeline` 的 `entries` 與 core 的 `TimelineItem` 沒有共同的型別名。

同名同義卻不同形，讀者必須記得「這份文件裡它長這樣」。

## Proposal

規則：每一對 `tracking-XXX` 與 `XXX`，凡是 `XXX` 已經定義的概念，`tracking-XXX` 一律 `$ref` 同一個 `$defs`，不得複製。`tracking` 專有的帳本欄位可以保留，但必須用 `recorded_` 或 `_at_chapter` 後綴，讓它一看就知道不是 `XXX` 的欄位。

### character

- 共用：`identity`（`CharacterIdentity`）、`relations`（`Relationship`）、`adult`（`CharacterAdult`）、`arc`（`CharacterArcBeat`）。
- `tracking-character` 專有：`current_location`、`current_goal`、`current_condition`、`current_abilities`、`current_beliefs`、`open_threads`、`header`。
- 刪掉 `relationships` 與 `state`：前者併入 `relations`，後者是 `current_condition`。

### knowledge

- `knowledge.Belief` 就是 `tracking-knowledge.sections` 的型別：`holder_id`、`fact_id`、`statement`、`belief_state`、`confidence`、`evidence_refs`、`learned_at`、`learned_from`。
- `tracking-knowledge` 只加 `notes` 與 `header`。
- `Reveal` 與 `FactEvent` 留在 `knowledge`，不下放到追蹤文件。

### relation

- core 的 `RelationEdge` 是關係本身；`tracking-relation` 是它的變更紀錄。
- 新 `RelationChange`：`relation`（`RelationEdge`）、`before`、`after`、`reason`、`recorded_at_chapter`。
- `from`、`to` 沿用 `RelationEdge` 的欄位，不另寫 `from_id`、`to_id`。

### timeline

- `tracking-timeline.sections.entries` 改名 `timeline_items`，項目型別是 core 的 `TimelineItem`。
- `header` 保留。

### state、context、record

沒有對應的非追蹤類別，維持現狀。若之後出現 `state`、`context`、`record` 的設定文件，再照同一規則對齊。

## 落地狀態

- `Thread` 片段已在 core：`summary`、`opened_at`、`due`。`tracking-promise` 與 `tracking-open-thread` 以 `allOf` 引用，`sections` 改用 `unevaluatedProperties`。
- `planted_at`／`payoff_at` 已統一成 `opened_at`／`due`；`tracking_commit.js` 的讀寫與示範資料同步。
- 尚未合併 `status` 的兩個 enum（生命週期不同），也尚未把 promise 與 open-thread 合成同一個 kind。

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
