# Agent Note: 資訊的兩層（真相與角色認知）統一模型

Status: Implemented（demo round-trip 由製作人裁定跳過，見 Landing）

## Problem

角色認知現在散在多個 schema，而且有三套詞彙：

- `tracking-state.timeline[*]`：`reader_knowledge`、`reveal_status`、`reveal_chapter`、`characters`。
- `tracking-character.knowledge[]`：一串自由文字。
- `tracking-knowledge`：`character_id`、`fact_id`、`learned_at`、`source`、`belief`（布林）。
- `tracking-event`：`reader { reveal_status, reveal_chapter }`、`participants`。
- `tracking-secret`：`holders[]`、`hidden_from[]`。
- `world.reveal`：`reader_at_chapter`、`characters_at_chapter`、`method`。
- `character.dramaturgy.secret`、`chapter-card.foreshadow`：又各自記一次。

同一件事「誰知道」，在五個地方用五種欄位表示。沒有辦法回答「這個角色現在相信什麼、他為什麼相信」。

## Proposal

三層受眾，兩個儲存層：

1. **真相層（作者全知）**：每個事實只存一次。這是設定層。
2. **角色層（每個角色的認知）**：信念指向事實，不複製事實。
3. **讀者層（敘事受眾）**：讀者已知或誤解什麼。它不是角色層，但用同一個 `Reveal` 事件表達。

### Core schema：`oh-story/knowledge/v1`

`$defs`：

- `Fact`
  - `fact_id`：穩定 id。
  - `statement`：一句命題。
  - `truth`：`true`、`false`、`unknown`。`false` 表示這是一個流傳的錯誤說法。
  - `established_at`：`{ chapter, story_time }`，引用 core `ChapterTime`。
  - `secret`：布林；是不是刻意藏著。
- `Belief`
  - `holder_id`：`character:<id>` 或 `faction:<id>`，引用 core `Ref`。
  - `fact_id`：指向 `Fact`。
  - `state`：`unaware`、`suspects`、`partial`、`believes_true`、`believes_false`、`knows`。
  - `learned_at`：`ChapterTime`。
  - `source`：`witness`、`told`、`document`、`deduced`、`deceived`、`assumed`。
  - `confidence`：0–100，可省略。
  - `evidence_refs[]`：支持這個信念的章節或文件。
- `Reveal`
  - `fact_id`。
  - `audience`：`reader`、`characters`、`public`。
  - `at_chapter`：整數。
  - `method`：揭露方式。
  - `changed_beliefs[]`：哪些 belief 因此改變。

### 命名理由

- `Fact`／`Belief`／`Reveal` 是劇本學的分工：事實、角色的模型、揭露事件。
- `holder_id` 對應 CK3 的持有者概念，不叫 `character`，因為勢力也能持有信念。
- `state` 是 STE100 的狀態詞，不用 `belief: true/false`；布林表達不了「懷疑」與「相信錯的版本」。
- `fact_id` 是命題 id，不是「已證實的事」；真假放在 `truth`。

### 套用到既有 schema

- `tracking-knowledge`：改成一份 belief 文件。`sections` 是 `fact`、`belief`、`reveal`。
- `tracking-event`：`reader { reveal_status, reveal_chapter }` 改成 `reveals[]`；`participants` 保留，belief 由 `Reveal.changed_beliefs` 指進來。
- `tracking-character`：自由文字 `knowledge[]`／`beliefs[]` 已退役（2026-12-22）。角色認知只由 `tracking-knowledge` 邊表示，沒有 `belief_ids` 這種獨立 id；belief 的主鍵是 `(holder_id, fact_id)`。
- `tracking-state.timeline[*]`：`reader_knowledge` 改成 `reader_belief`，`reveal_status` 改成 `reveal_state`（`hidden`、`partial`、`revealed`）。`reader_belief` 現在是投影（由 `tracking-fact` 的 statement 與 reader 狀態算出），作者只寫 `reader_note`。
- `tracking-secret`：`holders[]` 是 `Fact.secret` 為真的 belief；`hidden_from[]` 改成 `restricted_from[]`。
- `world.reveal`：三個散欄位改成 `reveals[]`（`Reveal`）。
- `character.dramaturgy.secret`：保留文字，另加 `secret_fact_id`。
- `chapter-card.foreshadow`：`action` 的 `plant`／`advance`／`payoff` 對應 `Reveal` 的建立與結算。
- `setting-index`：不存認知；索引條目可以顯示 `belief_count` 與 `secret_count` 這兩種衍生值。

### 三條不變量

1. 一個事實只存一次；角色只存 belief。
2. 一個 belief 只指向一個 holder；群體的相信要拆成成員的 belief 或一條 faction belief。
3. reader 與 character 分開；讀者知道的不能自動算成角色知道。

## Adversarial review

- 不是每個角色都需要 belief；沒有發生過的事就不建。
- `confidence` 不是所有 belief 都有；不要預設 100。
- `state` 的六值是封閉集合；新增值要改 schema，不是寫自由字串。
- 錯誤信念一定要能表示（`truth: false` 加上 `believes_true`），否則反派動機寫不出來。
- 不要把 `Fact.statement` 當成設定原文；它是可被引用的一句話，詳細內容仍在其餘設定檔。

## Landing

先落地唯讀投影（已完成）：`knowledge_report.js` 只讀 `_tracking-state.json` 的 `timeline` 與角色快照，輸出 `knowledge-report/v1`（`truth`、`character_knowledge`、`reader`、`unresolved`），不寫檔、不改 schema；它先證明現有資料能否歸戶，再決定要不要動 schema。

1. 建 `knowledge.schema.json`（core），分發到需要它的 skill。
   - 2026-12-15 已落地：`shared/references/data/knowledge.schema.json`（`oh-story/knowledge/v1`，`$defs` 為 `BeliefState`、`BeliefSource`、`RevealAudience`、`Fact`、`Belief`、`Reveal`），由 `shared/manifest.json` 分發給 `story-bible`、`story-long-write`、`story-proposal`。
   - 同批追加：`tracking-knowledge` 增加 `fact`、`state`、`confidence`、`evidence_refs`，`state` 以 `$ref` 指向共用 `BeliefState`；`proposal.js` 的 `SCHEMA_REFS` 註冊 `oh-story/knowledge/v1`。`belief` 布林保留，舊書仍可讀。
   - 落地盤點（2026-12-22 對現況核對）：`tracking-secret` 的 `holders[]`／`hidden_from[]` 已刪，只剩 `fact_id` 與處置欄位（見 `2026-12-22-fact-holder-single-concept.md`）；`world.reveal` 已刪，`world.World.Fact` 只留 `id`、`fact_id`、`statement`，舊書的 `sections.reveal` 由 `knowledge_migrate.js` 吸收（見 `2026-12-22-reader-reveal-ownership.md`）；`chapter-card.foreshadow` 作廢，`chapter-card` kind 已於 2026-12-19 刪除（見 `2026-12-19-chapter-card-migration.md`）；`character.dramaturgy.secret_fact_id` 決定不做，秘密的持有者、主體與隱藏狀態都已由 `tracking-fact`（`secret`、`subject_id`）與 `tracking-knowledge` 邊推出，再加指標等於第二份宣告（見 `2026-12-22-secret-projection.md`）。
   - 2026-12-15 編譯：`pnpm assets:check:shared` 退出 0；`pnpm build:dsh-plugin` 退出 0（Node 20 的 engines 警告，不影響編譯）。
   - 2026-12-15 詞彙收斂：`tracking-knowledge` 的 `character_id` 改 `holder_id`、`fact` 改 `statement`、`source` 改 `learned_from`，布林 `belief` 移除並在物化時讀成 `state`；`knowledge/v1` 的 `Belief.source` 同步改 `learned_from`。優先序見 `.agents/notes/proposed/architecture/2026-12-15-semantic-vocabulary-precedence.md`。
2. 先改 `tracking-knowledge` 與 `tracking-event`，因為它們已有 belief 欄位。
3. 再改 `tracking-character`、`tracking-state`、`world.reveal`。
4. `migration-map.json` 記舊名到新名：`reader_knowledge` → `reader_note`、`reveal_status` → `reveal_state`、`belief` → `belief_state`。角色自由文字 `beliefs`／「已知信息」沒有新欄位名：`knowledge_migrate` 把它轉成 `tracking-fact` 加 `tracking-knowledge` 邊，不是 `belief_ids`。
5. 用 demo 書 round-trip，最後才套真實書稿。
   - 2026-12-23 製作人裁定跳過：demo fixture 品質不佳、不具代表性，不再撰寫。範圍限第 5 步；理由是省下無效工時。退出條件：第一次套真實書稿時，若 `migration-map.json` 的舊名對不上或 round-trip 不等價，回頭補測再修。

## Risks

- 三層受眾容易被混成兩層；讀者層若省掉，誤讀與反轉就記不出來。
- belief 數量會爆炸；只記會影響劇情的 belief。
- 舊資料的 `knowledge[]` 是自由文字，遷移時只能先轉成 `state: knows` 的粗略 belief，再讓作者補正。
