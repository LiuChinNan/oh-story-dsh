# Agent Note: Schema 命名清單（全部同名欄位）

Status: Implemented

## Problem

`scripts/audit-schema-naming.mjs` 在 86 個唯一 kind、566 個欄位名中找到 91 個同名欄位。同名不一定是錯：同一個概念在不同文件可以有不同形狀；但兩個不同概念共用一個詞時，讀者和驗證器都無法從名字判斷。

## Decision

命名優先序：ID（x-tag）> 戲劇編劇學 > R-18 日式小說 > CK3。實體的 `id` 是 x-tag，詞彙的 `id` 是 slug；`*_id` 指向實體，`*_slug` 指向詞彙。以下逐一記錄 91 個名字的處置：applied 是本輪已改，keep 是確認語意相同，deferred 是確認語意不同但留到下一批。

- `abilities`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `action`（3 個 kind，4 種形狀）：applied。StateChange.action 改名 state_action；其他文件自己的 action 留待該文件改名。
- `active_from`（4 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `active_until`（4 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `adult`（3 個 kind，4 種形狀）：deferred。同一詞在不同文件是不同概念：章節場景、世界規範、beat。應改成 adult_scene、adult_norms、adult_beat。
- `after`（3 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `apply`（3 個 kind，3 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `arc`（2 個 kind，2 種形狀）：keep。角色弧線與大綱弧線，概念相同。
- `at`（4 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `attitude`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `audience`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `awareness`（3 個 kind，3 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `beats`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `body`（25 個 kind，3 種形狀）：deferred。一個是成人身體，一個是 Markdown 正文。正文應改成 md_body。
- `cast`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `category`（5 個 kind，3 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `chapter`（5 個 kind，3 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `chapter_range`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `character`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `characters`（7 個 kind，4 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `contested_by`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `cost`（2 個 kind，3 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `counts`（3 個 kind，3 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `direction`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `domain`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `effect_id`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `effects`（3 個 kind，4 種形狀）：applied。PersonState.history.effects 改名 applied_effects，與 catalog 的效果定義分開。
- `emotion`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `entries`（11 個 kind，8 種形狀）：deferred。泛用集合名。每個文件應改成它真正裝的東西，例如 draft_entries、prompt_entries。
- `event_id`（2 個 kind，3 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `evidence`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `fact`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `factions`（5 個 kind，3 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `foreshadow`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `from`（4 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `goal`（8 個 kind，3 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `group`（2 個 kind，3 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `health`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `hidden`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `hierarchy`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `id`（31 個 kind，8 種形狀）：keep。物件自身的身分。實體是 x-tag，詞彙是 slug，另見同名欄位的後綴規則。
- `identity`（4 個 kind，4 種形狀）：keep。每個文件的身分段落，概念相同。
- `importance`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `intensity`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `items`（4 個 kind，4 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `learned_from`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `location`（3 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `month`（2 個 kind，3 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `name`（11 個 kind，3 種形狀）：keep。顯示名。
- `norms`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `notes`（13 個 kind，2 種形狀）：keep。備註。
- `op`（4 個 kind，3 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `origin`（6 個 kind，3 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `owner`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `parent_item_id`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `places`（4 個 kind，4 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `position`（4 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `priority`（3 個 kind，3 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `reader`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `reason`（7 個 kind，2 種形狀）：keep。理由。
- `reveal`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `reveal_status`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `rhythm`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `role`（2 個 kind，3 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `schema`（3 個 kind，3 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `schema_version`（78 個 kind，5 種形狀）：keep。同一個契約版本概念，各文件共用。
- `scope`（3 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `secret`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `section`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `slot_status`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `sound`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `source`（3 個 kind，5 種形狀）：applied。VolumeSlot.source 改名 event_source；其餘 source 都是出處，語意相同。
- `species`（2 個 kind，3 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `stage`（3 個 kind，3 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `stakes`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `stance`（3 個 kind，3 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `state`（6 個 kind，4 種形狀）：deferred。同一個詞在知識、角色、追蹤文件意思不同，應按文件改名。
- `status`（7 個 kind，6 種形狀）：keep。每個 kind 有自己的生命週期，欄位名刻意相同，由 kind 決定 enum。
- `story_time`（5 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `strength`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `stress`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `summary`（30 個 kind，2 種形狀）：keep。摘要。
- `supersedes`（2 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `target`（6 個 kind，3 種形狀）：keep。多型引用 {kind, id}，由 kind 決定命名空間。
- `target_kind`（2 個 kind，3 種形狀）：keep。被指向對象的類別，與 target 成對。
- `title`（4 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `to`（4 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `turn`（4 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `visibility`（3 個 kind，3 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。
- `voice`（2 個 kind，3 種形狀）：keep。角色聲音與文體聲音，概念相近但由所在文件限定。
- `volume`（3 個 kind，2 種形狀）：keep。同一個概念；形狀差異由所在 kind 決定，欄位名刻意一致。

## Consequences

- applied 的四個改名已同步到 schema、腳本與測試：`event_source`、`state_action`、`applied_effects`、以及先前批次的實體 id。
- deferred 的項目需要逐文件改名，會動到 proposal、tracking 與 outline 的資料契約；沒有書內 JSON 資料，所以不需要資料遷移。
- keep 不是忽略，而是確認同名同義；形狀差異由該 kind 的 schema 收緊。

## Verification

```bash
node scripts/audit-schema-naming.mjs
pnpm test:story-sim
pnpm verify
```
