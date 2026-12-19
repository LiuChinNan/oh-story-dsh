# Agent Note: 場景、節拍與規範：先正名，再共用品片

Status: Implemented

延續並取代 `.agents/notes/proposed/architecture/2026-12-15-scene-beat-norm-types.md`（原案是升成 `core.Scene`／`core.Beat`／`core.Norm` 的大統一）。相關：`.agents/notes/implemented/architecture/2026-12-15-schema-naming-ledger.md`、`.agents/notes/proposed/architecture/2026-12-15-tracking-mirrors-kind.md`。

## Problem

同名概念散落多處且形狀不同，讀者要靠所在文件才猜得出語意。2026-12-16 對帳後，原案的部分前提已變：`IntimacyScene` 由 `IntimatePlan`／`IntimateRecord` 取代，`Cut` 併入 `Sequence`，`core.Dramatic` 已落地，`Norm` 已由 world 與 faction 共用。真正剩下的問題是判準錯了：原案把「同名」當成「同型」，於是往合併走，會製造大雜燴。

## Decision

以「是否同一個改變理由」為判準，而不是名字是否相同。

- 同因且欄位交集高：抽片段共用。`Dramatic` 已共用；`Norm` 留在 `social.module`，補 `scope`（global／faction）、`enforced_by`（x-tag）、`maturity`（general／adult）。
- 不同因或交集低：不共用，改限定名。`chapter-card.sections.scene` 改名 `sections.intimate`；`beat-map` 的 `$defs.Beat` 改名 `$defs.BeatRange`；`ScenePlan.Scene` 刪掉本地重複的 `want`，交給 `Dramatic`。
- 不建 `core.Scene` 與 `core.Beat`。

## Alternatives considered

- 統一共用型別（原案）：概念上最整齊，但 `BeatMap.Beat` 是段落覆蓋的執行期契約、`ChapterCard.Beat` 是敘事單位、`Sequence.Scene` 是分鏡投影格，三者為不同原因修改；合併會讓必填與 `unevaluatedProperties` 互相打架，也稀釋成人記錄的語意。
- 只改名稱、不量交集：會讓 `chapter-card` 與 `scene-plan` 的 `Scene` 繼續各自漂移，等於什麼都沒解決。

## Consequences

- 每個型別只有一個改變理由；改動是局部改名與欄位增補，可逆、可分批。
- 同名概念的讀者要學會限定名，短期看起來不如單一萬用名「統一」。
- 提案筆記仍是舊的大統一寫法，保留作歷史；本筆記是現行結論。

## Verification

- `node scripts/build-adult-template-doc.mjs --check`：乾淨。
- `node --test`：adult-template、beat-map-schema、beat-contract、sequence-schema、schema-consistency、oh-story-schemas、json-schema、docs-path-references、outline-migrate、writer-prompt-scene-gaps、proposal-adopt-cli、writer-prompt-beat-sheet、demo-fixture-antqueen-trimmed 全過。
- `node scripts/sync-shared-assets.mjs --check`：乾淨。
- `ael check --strict --depth`：0 errors, 0 warnings。
- 提交：569cbff（第一批正名）、dfe1c48（Norm 欄位）、f028012（蟻后的前夜 fixture 說明與守門測試）。
