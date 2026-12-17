# Agent Note: 身分命名的門檻與 fixture 群組

Status: Implemented

## Problem

身分命名有三個缺口，而且都不是靠再跑一次審計能補的：

- `audit:naming` 只報告，不在 `pnpm verify` 裡；一個違反後綴契約的 commit 可以全綠通過。
- 審計的 `EXEMPT` 讓 `entries`、`source`、`action` 永遠不出現在同名報告裡；「沒有回報」不能當成「已經乾淨」。
- 後綴與身分是否一致（`_id` 指實體、`_slug` 指詞彙、`_ref` 指邏輯引用）沒有任何測試鎖住；`schema-consistency` 只驗 x-tag 圖案與 glossary 沒有失效名。

另外，現有的 audit 測試把測資寫在測試檔裡，新增一個情境要同時改斷言與資料，情境無法獨立增修。

## Decision

- Fixture 群組放 `scripts/tests/fixtures/schema-naming/`，一個檔案一個情境群：`identity-shapes.json`（各種身分與非身分）、`naming-flags.json`（四條旗標與乾淨案例）、`document-shapes.json`（文件自身 id 與它持有的引用）、`lists.json`（清單欄的元素身分）。
- 新增 `scripts/tests/naming-identity-gate.test.mjs`：
  - fixture 驅動：分類器、旗標、文件形狀與清單身分都直接讀群組資料。
  - 真實樹政策：不得出現 `id_for_slug`、`slug_for_x_tag`、`ref_for_identity`；每個裸 `id` 站點必須登記在 `BARE_ID_SITES`。
- `BARE_ID_SITES` 目前 30 個站點，分三類：文件根層自己的 id、`$defs` 型別自己的 id、引用別人的戳記。
- 戳記先改名為 `{ storyboard_slug, revision }`（2026-12-17）：分鏡文件 id 目前是 Slug，名字照實說。等分鏡領 x-tag 後再改成 `storyboard_id`。兩個站點已從 `BARE_ID_SITES` 的債務區移除。

## Alternatives considered

- 直接把 `audit:naming` 加進 `verify`：它仍有 `EXEMPT` 與依 name 聚合的視角，會給人「審計乾淨等於契約成立」的假保證。先鎖住真正可判定的兩條規則。
- 一次改完筆記列的五個名字：實測 `adult` 已不是任何 schema 的屬性名，`entries` 與 `source` 的所有站點都是同一個 glossary 意思，真正同名不同義的只剩 `state` 與 `action`。範圍由證據決定，不由清單決定。
- 把裸 id 全部改成 x-tag：局部鍵（事件選項、場景、文件段落）不需要跨檔身分，全面 x-tag 會讓提示詞不可讀。

## Consequences

- 新增裸 `id` 站點會讓 `test:scripts` 失敗，直到有人更新清單並說明它是自己的身分還是引用。
- 後綴寫反（例如把 `character_id` 改成 `character_slug` 卻仍存 x-tag）會立刻失敗。
- `ChapterCard.ForeshadowMove.action` 已改名 `move`（2026-12-17）；`BibleOutput` 的兩個 `action` 與 `state` 是下一批。
- 這不是完整保證：`entries`、`source`、`action` 仍靠人工判讀，`id_for_slug` 也看不出「這個 slug 其實指向一個實體」。

## Verification

```bash
node --test scripts/tests/naming-identity-gate.test.mjs
node --test scripts/tests/audit-schema-naming.test.mjs
pnpm test:schema-consistency
ael check --strict --depth
```
