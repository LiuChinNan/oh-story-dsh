# Agent Note: 候選提案帳本（typed target 與逐節點 accept/reject）

Status: Implemented

本版修正前一版的 target 設計：target 不再是檔案路徑，而是邏輯身分；提案對齊三層流程的每一個節點。

## Problem

- 前一版把 item 的 target 寫成 `settings/characters/林晚.md` 這種路徑。路徑不是身分：同一件事可能是 `settings/characters/林晚.md`、`設定/角色/林晚.md`，`spec_file_names` 一換又不一樣。用路徑當鍵，否決記憶會在換方言後失效。
- 三層流程的每一個節點都可以被接受或否決：開新書、故事核心、全書大綱、卷綱、章綱、初始設定、排章綱、寫章、去味、審查、修訂、採用、自動跑、卷末體檢、反推設定、下一卷、收尾體檢、出圖、EPUB、封面。前一版只有通用檔案，沒有節點身分，無法回答「這個節點被否決了嗎」。
- 被否決的提案沒有進入下一次生成的上下文，同一個壞點子會換句話重生。

## Proposal

### 1. Target 是邏輯身分

```json
{ "kind": "character", "id": "林晚" }
```

等價的緊湊寫法 `character:林晚`。路徑由 target registry 經 `layout.js` 解析，不存進 target。

### 2. Target registry

每個 kind 宣告：id 規則、解析路徑、schema、允許的 op、accept 單位、validator。

設定層：

- `book`（單例）：整本書的建立骨架。
- `book.config`（單例）：`.story/config.json` 的 `layout`、`spec_language`、`spec_file_names`。
- `rules.project`（單例）：CLAUDE.md／AGENTS.md 的 oh-story 管理塊。
- `premise`、`synopsis`、`style`、`relationships`（單例）：settings 下的設定檔。
- `character:<名>`、`faction:<名>`、`world:<主題>`：一個設定條目一檔。
- `visual-assets`、`visual-prompts:<IMG>`：視覺設定與提示詞。

大綱層：

- `outline.book`（單例）：全書大綱。
- `outline.volume:<卷號>`：卷綱。
- `outline.event:<卷號>/<slot 或 eventId>`：卷綱或 story-sim 的一格事件。
- `outline.chapter:<章號>`：章綱。
- `outline.storyboard:<章號>`：分鏡。

正文與追蹤：

- `chapter:<章號>`：正文，含 write／deslop／review／revise／adopt 各階段的提案。
- `tracking.state`、`tracking.context`、`tracking.foreshadow`、`tracking.timeline:<id>`、`tracking.character:<名>`、`tracking.personal:<slug>`、`tracking.record:<章號>`。
- `illustration:<IMG>`、`cover`、`export.epub`。

`outline.event` 對應 `story-sim.schema.json` 的 `volumeSlot`：`index`、`eventId`、`source`、`name`、`month`、`chapter`、`status`、`score`、`reason`。一個 slot 就是一個可接受／否決的 target。

### 3. 三層流程的節點對照

① 開書層：

- `opening.book-create`（訪談／參考骨架／匯入）→ `book`，另含 `rules.project`。
- `opening.core`（故事核心）→ `synopsis`。
- `opening.book-outline`（全書大綱）→ `outline.book`。
- `opening.volume-outline`（第一卷卷綱）→ `outline.volume:1`。
- `opening.chapter-outlines`（前 10 章章綱）→ `outline.chapter:1..10`，每章一個 item。
- `opening.settings`（初始設定）→ `character:*`、`faction:*`、`world:*`，每條目一個 item。
- `opening.rules`（寫作公約）→ `rules.project`。

② 卷層：

- `volume.chapter-outlines`（排這一卷）→ `outline.chapter:N..M`，每章一個 item。
- `volume.chapter.write`、`.deslop`、`.revise`、`.adopt` → `chapter:N`；審查的 findings 是同一提案的子 item。
- `volume.chapter.review` → `chapter:N` 加 finding items。
- `volume.autopilot`（整卷自動跑）→ 多個 `chapter:N` 提案，逐章接受。
- `volume.checkup`（卷末體檢）→ `outline.volume:N` 的更新草案加 `tracking.state` 的檢查結果。
- `volume.settings-backfill`（反推設定）→ `character:*`、`world:*`、`faction:*`、`tracking.character:*`、`tracking.state`。
- `volume.next`（開下一卷）→ `outline.volume:N+1`。

③ 收尾層：

- `closing.checkup` → 同 `volume.checkup`。
- `closing.settings-final` → 同 `volume.settings-backfill`。
- `closing.illustrate`（出圖）→ `illustration:<IMG>`。
- `closing.export`（EPUB）→ `export.epub`。
- `closing.cover`（封面）→ `cover`。

### 4. 節點決策狀態

每個節點保留每一次嘗試，不覆寫：

```json
{
  "node": "volume.chapter.write",
  "attempt": 2,
  "proposalId": "prop-0017",
  "status": "partial",
  "acceptedItems": ["i1"],
  "rejectedItems": ["i2", "i3"],
  "reason": "第 13 章的動機斷裂",
  "at": "2026-12-12T00:00:00Z"
}
```

- `accepted`：節點完成，流程前進。
- `partial`：已接受的 item 完成，被否決的 item 留待重跑。
- `rejected`：節點不算完成，也不自動重跑；總覽顯示理由，作者可按「帶著否決理由重試」。
- `pending`：有提案未決。

`story-flow.ts` 的 `nextStep` 只把 `accepted` 當完成；`rejected` 是決策阻塞，不是完成，也不是失敗。

### 5. Proposal schema v2

```json
{
  "schema_version": 2,
  "id": "prop-0017",
  "node": "volume.chapter.write",
  "origin": { "skill": "story-long-write", "step": "write", "prompt_hash": "sha256:..." },
  "created_at": "2026-12-12T00:00:00Z",
  "status": "pending",
  "items": [
    {
      "item_id": "i1",
      "target": { "kind": "chapter", "id": "12" },
      "op": "create",
      "candidate_id": null,
      "path_hint": "chapters/第012章_標題.md",
      "before_sha256": null,
      "after": "……提案全文……",
      "after_sha256": "sha256:...",
      "status": "pending",
      "rejection": null
    }
  ],
  "rejection": null,
  "supersedes": null
}
```

`path_hint` 只是顯示與除錯用，不是身分。文件類 target 的 `after` 可改存 `candidate_id`，沿用 `.story/candidates/` 的內容儲存；提案只負責決策。

### 6. 接受與否決

- `accept --all`：全部 pending items 套用，提案變 `accepted`。
- `accept --items i1,i3 --reason ...`：套用指定 items，其餘轉 `rejected`，提案變 `partial`。
- `reject --reason ...`：全部 pending items 轉 `rejected`，提案變 `rejected`。
- 套用前比對 `before_sha256`；不同即衝突，不覆寫。
- 文件 target 走 `candidate.js accept`；`tracking.*` 走 `tracking_commit.js`。
- 每個 item 可帶 `section`；`pool --target` 投影出每個 section 的 candidates、accepted_pool 與 current。被否決的候選留在 candidates，不消失。
- 每個 item 套用前備份到 `.story/work/proposal-backup/<提案 id>/`。

### 7. 否決記憶與重複防線

- rejected 提案永久保留原文、target、理由、時間。
- `context --target character:林晚` 或 `--node volume.chapter.write` 輸出：

```text
## 已否決提案（不要重提）
- [character:林晚] 能力改成時間停止。理由：與金手指規則衝突。
- [chapter:13] 讓配角突然背叛。理由：沒有鋪墊。
```

- 指紋是 `${kind}:${id}:${normalize(after)}`。同 target、同指紋 → 拒絕建立。
- 近似重複用 token shingle 的 Jaccard；超過 0.8 預設拒絕，可附理由 override。
- 誠實限制：模型仍可能換句話重提；提示詞加指紋只能降低，不能保證。

### 8. CLI

```text
node proposal.js create  --project <書> --input <提案.json>
node proposal.js list    --project <書> [--node ...] [--target character:林晚] [--status pending]
node proposal.js show    --project <書> --id <id>
node proposal.js accept  --project <書> --id <id> --all
node proposal.js accept  --project <書> --id <id> --items i1,i3 --reason "<其餘退回的原因>"
node proposal.js reject  --project <書> --id <id> --reason "<原因>"
node proposal.js retry   --project <書> --node <node> --reason "<新的方向>"
node proposal.js context --project <書> [--node ...] [--target ...] [--limit 20]
```

## 目前進度

提案帳本是獨立 skill `story-proposal`（純 skill 與 CLI，沒有專屬 UI），第一切片已實作：

- `packages/knowledge/oh-story/skills/story-proposal/SKILL.md`：五個章節動作就是節點，adopt 等於最終接受。
- `.../references/target-registry.md`：target kinds、node 對照、狀態與否決記憶。
- `.../scripts/proposal.js`：typed target registry、node 白名單、create／list／show／accept all／accept partial／reject／context／pool／materialize／nodes、精確指紋防重、衝突偵測、備份與原子寫入、tracking target 拒絕、external target 只記決策。`materialize` 把 accepted_pool 物化成各 file-backed kind 的 JSON 文件（設定條目、設定單例、大綱；canonical 英文目錄，`kind` 與 `sections` 由 `document.schema.json` 驗證）。
- `scripts/tests/proposal.test.mjs`：38 項；另有 layout.js 與 fs-safe.js 的副本哈希一致測試。
- `manifest.json` 已重新索引為 18 個 skills；`story-long-write` 的流程銜接已指向 `/story-proposal`。
- 近似重複防線與 `retry` 已完成：token shingle 的 Jaccard 超過 0.8 預設拒絕，item 可附 `override_reason` 越過並留下理由；`retry` 只輸出上次否決理由加新方向，不改帳本。
- `story-flow.ts` 接線已完成：提案決策投影成步驟 gate，被否決或部分接受的提案會擋住該步驟，總覽顯示狀態與卡住面板；章節提案按章號分開比對，待決提案只標示不擋路。
- 決定不做：tracking target 自動套用。提案接受只是決策，主帳仍只由 `tracking_commit.js` 寫；要自動化得先把該腳本移到 `shared/`，避免第二套寫入邏輯。
- 第二階段的 tracking 條目檔遷移已另開筆記：`.agents/notes/implemented/architecture/2026-12-14-tracking-entry-files.md`。
- TODO（第二階段）：讓 `tracking-*` 檔案取代主帳裡的 `foreshadow`、`timeline_events`、`character_snapshots`，主帳只留位置。第一階段先做視圖加位址層，`_tracking-state.json` 仍是唯一結構化權威。
- 已定邊界：review findings 是 `chapter:N` 提案的子 item（`role: "finding"`）。

## Alternatives considered

- target 用檔案路徑：換方言就失效，已被否決。
- 每個節點一個 JSON 檔、不共用 target registry：同一個角色會在十個節點各有一份身分，無法合併否決記憶。
- 只做章節提案：設定、卷綱、事件、封面都會重複生成，漏洞更大。
- 用對話記憶：跨會話消失。

## Consequences

- target registry 會隨新 artifact 成長；沒登記的 kind 必須拒絕，不能默默當成路徑。
- 部分接受的 item 狀態與節點狀態是兩層投影，UI 要顯示清楚。
- 近似重複門檻可能誤擋真的改好的提案；override 要留理由。
- 提案模式與直接寫作並存時，作者可能忘了 accept；總覽要顯示 pending 數。
- 卷末體檢同時改卷綱與追蹤，跨 target 的提案要有套用順序（先追蹤檢查、再卷綱草案）。

來源：`packages/knowledge/oh-story/skills/story-long-write/references/artifact-layout.md`、`.../scripts/candidate.js`、`.../scripts/tracking_commit.js`、`.../references/data/story-sim/story-sim.schema.json`、`.../references/flow-drafting.md`、`.../references/flow-revision.md`，以及 novel-studio 的 `studio/pipeline.py` 與 `studio/revisions/`。
