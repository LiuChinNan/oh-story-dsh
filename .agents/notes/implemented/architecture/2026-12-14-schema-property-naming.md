# Agent Note: Schema 屬性命名審計

Status: Implemented

## Problem

`pnpm audit:naming` 對 103 份 schema 回報 80 組「同名不同形」的屬性。這個數字本身不是缺陷清單：`id`、`status`、`schema_version`、`adult` 等名字在不同 kind 裡本來就有不同形狀，`docs/DATA-CONTRACT.md` 甚至明說 tracking 的 `status` 是刻意多型。真正的缺陷判準是 `field-glossary.json` 的一詞一義：同一個名字是否承載了詞彙表定義不了的第二個概念。

逐條對照後，真正違反一詞一義的只有兩處：

- `proposal` 的 item `role`：值是 `change` 或 `finding`，但詞彙表把它定義成「功能位：這個人在故事或系統裡是做什麼的」，描述與值不符，也和 `CharacterIdentity.role`、`FactionRoleEntry.role` 撞義。
- `volume-outline` 的 `KeyPoint.chapter`：型別是字串，實際存「第 6 章」「第 10-11 章」，而其他所有 `chapter` 都是整數章號。同名不同概念。

其餘碰撞是合法的情境差異：`characters` 在 tracking 是名冊、在 knowledge-report 是參與者、在 counts 是數量；`target` 在 proposal 是 `Target` 物件、在關係是字串 id；`group` 一律是「分組名」，只是分組維度不同。把它們全部改名會破壞已持久化的書稿契約，換不到清楚度。

## Decision

只改真正一詞多義的兩處，其餘保留並記錄理由。

- `proposal.items[].role` -> `item_type`。值仍為 `change`／`finding`；描述改成「提案項目的種類」。舊提案檔在讀取時把 `role` 正規化成 `item_type`，寫入只寫新名。
- `volume-outline.$defs.KeyPoint.chapter` -> `chapter_ref`。型別仍是字串，因為它可以是單章、區間或清單；描述改成「章號引用」。舊 JSON 的 `chapter` 在結構化時搬到 `chapter_ref`。
- `field-glossary.json` 新增 `item_type` 與 `chapter_ref` 兩個詞義；`chapter`、`role` 保留給其他正當用途。
- 不做全域批次改名。`id`、`status`、`schema_version`、`action`、`adult`、`target`、`group`、`characters`、`counts`、`from`、`goal`、`cost`、`source`、`items`、`places`、`effects`、`identity`、`factions`、`event_id`、`entries`、`category`、`apply` 都維持原名。
- 2026-12-15：`knowledge-report` 同一份文件內的一詞多義，依同一個判準改名。`TruthEvent.id`（事件 id）與 `CharacterKnowledge.id`（角色名）都叫 `id`，改為 `fact_id` 與 `character`；`CharacterKnowledge.source`（檔案路徑）與 `Unresolved.source`（來源位置）都叫 `source`，改為 `path` 與 `at`；`RevealedFact.text`（讀者描述）與 `Unresolved.text`（原始值）都叫 `text`，改為 `statement` 與 `raw`。頂層 `truth` 改 `facts`，因為 `truth` 已是 `Fact` 的真假值；`TruthEvent` 改 `FactEvent`；`RevealedFact` 改 `ReaderFact`，因為 `hidden` 裡放的是未揭示事實，舊名不誠實。

## Alternatives considered

- 把 80 組碰撞全部改名：會改動數百個持久化欄位、所有腳本、測試與既有書稿，而且多數改名只是換一個同樣泛用的詞。這是相容性崇拜的反面，也是命名上的過度矯正。
- 只改 schema，不在讀取端正規化舊資料：舊提案與舊卷綱 JSON 會驗證失敗。持久化資料是真正的契約，所以留一條讀取遷移。
- 把 `role` 改成 `intent`：`intent` 已用在 `volume-outline` 的「本卷定位」，會製造新的碰撞。`item_type` 與 `item_id`、`item_status` 同一個視角。
- 把 `KeyPoint.chapter` 改成 `chapter_range`：它也可以只放單章，`chapter_ref` 比 `range` 誠實。

## Consequences

- 新寫入的提案與卷綱使用新名；舊資料可讀，下次寫入時自然換成新名。
- `docs/api/index.html` 由 `pnpm docs:api` 重新產生。
- 命名審計的碰撞數仍高，這是刻意的：它是一個報告工具，不是改名清單。後續若真的要收斂，應先改 `field-glossary` 的語義，再談改名。

## Verification

TDD：先加三條會失敗的測試（proposal 的 `item_type` 與舊 `role` 讀取、volume key point 的 `chapter_ref`、舊 `chapter` 搬移），確認失敗原因正確，再做最小實作。

```text
node --test scripts/tests/proposal.test.mjs scripts/tests/outline-migrate.test.mjs
node --test scripts/tests/schema-consistency.test.mjs scripts/tests/oh-story-schemas.test.mjs
pnpm --filter @oh-story/dsh exec vitest run tests/story-flow-state.test.ts
pnpm docs:api
pnpm verify
```

全部通過：56 項 schema 相關測試、30 項 story-flow-state 測試，最後 `pnpm verify` 全綠。

2026-12-15 的 `knowledge-report` 改名：

```text
pnpm test:knowledge-report
node scripts/check-oh-story-schemas.mjs packages/knowledge/oh-story
```

`knowledge-report` 9 項測試全過；schema lint OK。
