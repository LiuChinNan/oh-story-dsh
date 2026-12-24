# Agent Note: 對外身分一律 x-tag

Status: Implemented

## Problem

tracking 的對外鍵仍是顯示名：交易 snapshot 以 `character_snapshots.<名字>` 為鍵，狀態與視圖也以名字索引，entry 檔名有時是名字。名字會變、會重複、有中文與別名；x-tag 才是穩定身分。製作人 2026-12-20 裁定：所有對外 id 改成 x-tag，snapshot 也一樣。

## Proposal

規則：對外身分一律 x-tag。顯示名只留在 `identity.name`，不再當鍵、檔名或引用。

要改的介面（硬切，不留名字 fallback）：

- 交易 snapshot 鍵：`character_snapshots`、`faction_snapshots`、`world_snapshots` 一律用 x-tag。
- 追蹤狀態與視圖：`state.characters`、`state.factions`、`state.world`、manifest、`context.md` 的鍵與排序。
- entry 檔名與 `review_id` 的 subject：用 x-tag，不用名字。
- 交叉引用：belief 的 holder、secret 的持有者、relation 的兩端、`active_character_names`。
- `settings-compile` 的 `apply.when` 角色事實：以 x-tag 找到角色文件，不再用 `identity.name` 索引。
- 提案 target：`character:<x-tag>`、`faction:<x-tag>`、`world:<x-tag>`。

顯示名怎麼來：需要人看的投影（摘要、視圖標題）從 `identity.name` 查，查不到就顯示 x-tag，不猜。

分階段（每階段都要能跑完整測試）：

1. 交易正規化：snapshot 鍵改 x-tag，`normalizeSnapshots`／`normalizeFactions`／`normalizeWorld` 拒絕非 x-tag；測試 fixture 同步。
2. 狀態、manifest 與視圖：鍵與排序改 x-tag；顯示名在渲染時查。
3. entry 檔名、review subject、交叉引用。
4. `settings-compile`、提案 target、bible 索引。
5. demo fixtures 與文件。

## Alternatives considered

- 保留名字，另存 x-tag 欄位：拒絕。兩個鍵就是兩個身分，名字改了又會漂移。
- 只在 snapshot 用 x-tag，其餘留名字：拒絕。跨層時要來回映射，等於兩套身分。
- 先加別名表做相容：拒絕。硬切，舊資料一次性改名。

## Risks

- 既有書的資料要一次性改名；同名不同人、改名後的名字都要處理。
- 中文名對 x-tag 的對照只存在設定文件；缺文件時必須拒絕，不能鑄一個猜的 id。
- 視圖與測試大量依賴名字，改動面大；分階段可降低一次爆掉的風險。
- 共享腳本已無 `portableNameKey(...)` 呼叫（`tracking-model.js:10`、`tracking-transaction.js:17` 只剩未使用的 import）；顯示名由 `identity.name` 查，查不到顯示 x-tag，不猜。

## Verification

以 `codebase-memory-mcp` 圖譜（generation `2026-12-24T10:53:57Z`）與現行實作對帳：`tracking-model.js#normalizeSnapshots`（205–213）、`normalizeSubjectMap`（217–225，條目 id 即檔名）、`normalizeFactions`（229）、`normalizeWorld`（234）、`normalizePersonalState`（666–675）、`requirePersonStateShape`（685–710）、`normalizePersonalSnapshots`（718–731）全數以 `isXTagId` 拒絕非 16 位小寫 x-tag 的鍵；`tracking-transaction.js#proposeTransactionLocked`（713–813）直接用快照鍵做帳本 id，不解析顯示名，也不鑄猜的 id；`tracking-views.js:15` 由 `mintXTag` 鑄視圖 id。AEL `entity_ids_are_x_tags` 已綁定 `scripts/tests/naming-identity-gate.test.mjs` 與 `scripts/tests/audit-schema-naming.test.mjs`（red-green 證據見 `b2444114`）。

## Landing

分階段已落地，對應 implemented 決策筆記：`2026-12-14-x-tag-identity-consolidation.md`、`2026-12-15-catalog-x-tag-identity.md`、`2026-12-16-character-x-tag-ids.md`、`2026-12-17-personal-state-keyed-by-x-tag.md`、`2026-12-17-identity-naming-gate.md`、`2026-12-18-participants-and-ref-identity.md`、`2026-12-22-tracking-query-no-md.md`。第 5 階段的 demo fixtures 與文件已於 2026-12-22 重建（`2026-12-20-antqueen-fixtures-rebuild.md`、`2026-12-23-antqueen-2029-trimmed.md`）。

來源：`2026-12-20` 製作人裁定，以及上述 implemented 筆記。
