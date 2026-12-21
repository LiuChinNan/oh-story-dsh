# Agent Note: 讀者揭露由事實持有，事件只記發生過什麼

Status: Implemented

## Problem

同一件事「讀者知道多少」現在有三份可寫來源：

- `tracking-event.sections.reader`：`reveal_status`、`reveal_chapter`、`belief`。
- `tracking-fact.sections.reader`：`reveal_state`、`reveal_chapter`、`method`。
- `world.World.Fact`：`reveal_status`（中文 enum）、`reveal_chapter`，同時又有 `fact_id` 可以指回真相層。

`knowledge_report.js` 已經在對帳這三者並輸出 `reader_reveal_mismatch`。對帳器的存在證明沒有單一權威；它不該是長期的解法。

口徑：以下都是 fixture 書稿的實例數，以 JSON 文件計。

- `tracking-event` 共 216 份，216 份全部帶 `sections.reader`，216 份全部有 `reader.belief` 自由文字；`reveal_status` 是 `hidden` 189、`revealed` 27。
- `tracking-fact` 共 27 份；`reader` 是 `hidden` 19、`revealed` 8、`partial` 0。沒有任何事實有兩次以上的讀者揭露。
- `tracking-knowledge` 共 50 條 belief 邊、9 個持有者；每個事實最多 4 條邊，27 個事實中有 18 個有兩條以上。`belief_state` 是 `knows` 42、`believes_true` 3、`believes_false` 3、`suspects` 2。
- `migration-map.json` 的 `tracking` 只涵蓋 `tracking-character`、`tracking-context`、`tracking-foreshadow`、`tracking-record`；`tracking-event` 不在內，也沒有值對照區。

多值的是角色認知，不是讀者狀態。讀者的問題是重複，不是粒度。

## Decision

採用 A：狀態優先（state-first）。一句話：事件擁有「發生過」，事實擁有「現在」，計畫擁有「打算」；同一件事只能有一層擁有它。

1. `tracking-fact.sections.reader` 是讀者狀態的唯一權威。
2. `tracking-event` 刪除 `sections.reader`；新增 `sections.reveals[]`，項目形狀對齊 `Beat.RevealMove`（`fact_id`、`audience`、`holder_id`、`method`），章號用事件自己的 `at`，不重寫。
3. `reader.belief` 是自由文字，不是狀態：降為事件備註或明確的 `reader_note`，供作者閱讀，不參與對帳，也不複製到 `Fact`。
4. `world.World.Fact` 刪除 `reveal_status` 與 `reveal_chapter`；`fact_id` 必填，`statement` 只留世界觀的在地說法。
5. 前置切片：依 `2026-12-22-fact-holder-single-concept.md` 刪除 `core.Fact.holder_ids` 與 `hidden_from_ids`，持有者只由 `BeliefCore.holder_id` 表達。
6. `migration-map.json` 的 `values.reveal_status` 記中文 enum 到英文 enum 的對照，由 `knowledge_migrate.js` 消費；`tracking-event` 不加欄位對照，因為事件視圖是一張表，而舊時間線的匯入讀的是已退役的容器 JSON，不是 Markdown 段落。

不變量：

- 一份資料只有一個可寫來源；對帳器只報告，不補寫。
- 一個事實只存一次，其他文件只引用 `fact_id`。
- 一個持有者對一個事實只有一條 belief 邊。
- 讀者層與角色層分開；讀者知道不自動等於角色知道。

## Alternatives considered

- 事件帳本（event-first，B）：`tracking-event.reveals[]` 是權威，`Fact.reader` 是投影。它能保留歷史、表示誤導後更正，也能審計「第 3 章當時讀者相信什麼」。但它需要章內序，而 `at` 只有 `chapter` 與 `story_time`，同章兩個事件誰先誰後沒有資料；事件帳本沒有序就不是帳本。它也會反轉 `2026-12-18-knowledge-typed-ledger.md` 已落地的「reader 只取自事實」，依 AGENTS 必須開新筆記連結舊筆記。只有 27 份事件是 `revealed`，189 份是 `hidden`，為此付 fold、排序、去重與快取驗證的固定成本不划算。
- 保留雙寫，靠對帳器：兩份資料永遠有漂移風險，而且只為了省一次掃描。
- 只改 tracking，不改 world：共用片段留著舊欄位，下一個 kind 還是會寫出第二份真相。

## Consequences

- 216 份事件的 reader 狀態被移除；其中 189 份 `hidden` 幾乎沒有資訊。
- 失去同一事實多次揭露的表達；`sequence_view` 的同章先藏後給假陽性仍然存在，這是已知代價。
- `reader.belief` 的 216 份文字需要明確落點，否則 `writer-prompt-assembly.js` 會失去寫作時的讀者錨點。
- 三套詞彙（schema 英文 enum、`world.Fact` 中文 enum、materialized timeline 中文）要一次收斂成一套，並附值對照。
- `story-long-write`、`story-review`、`story-import`、`dsh-plugin` 各有一份 tracking 腳本；每次改動都要同步。

## Risks

- 若真實書稿出現大於等於 10% 的事實有多次讀者揭露，A 的 thesis 被推翻，應改 B，並保留本筆記作為連結。
- 遷移時把 `hidden` 的事件直接丟棄，會連同自由文字中的部分知道一起丟；必須先統計再批次處理。
- `tracking-event.sections.fact` 與 `fact_id` 沒有連結；`reveals[].fact_id` 要人工填或做可靠的比對，不能靠 statement 字串猜。
- `knowledge_report` 的 `reader_reveal_mismatch` 在來源刪除後會變成永遠 0 的死碼，要刪掉或改成新用途。

## Verification

已執行（工作區，尚未提交）：

- `node --test --test-concurrency=4 scripts/tests/*.test.mjs`：1514 tests，1513 pass，1 fail。唯一失敗是 `shared-consumers` 的 `narrows every module fragment…`，已用 stash 在未改動的樹上重現，與本次改動無關。
- `node scripts/check-oh-story-schemas.mjs packages/knowledge/oh-story`：exit 0。
- `node scripts/build-kind-inventory.mjs --check`：93 kinds，無漂移。
- `pnpm check:modules`：12 tests，0 fail。
- `node scripts/sync-shared-assets.mjs --check`：exit 0。
- 示範書 `antqueen-sub-knowledge-typed`：`knowledge_report` 無衝突；事件只帶 `reveals` 與 `reader_note`，`tracking-fact.reader` 是唯一讀者狀態。

落地判準（已達成）：

- 遷移後 `holder_ids` 在 schema 與書稿都是 0 次。
- `world.World.Fact` 只收 `id`、`fact_id`、`statement`。
- `tracking-event` 不再有 `reader`；舊的 `reader.belief` 以 `reader_note` 保留。

Stop rule：落地後遇到第一個需要第二次揭露的事實，先把 `ReaderReveal` 擴成 `steps[]`（仍屬 A）；只有需要「任意章號的讀者版本」查詢，或 `steps` 超過 2 時，才升 B。

來源：`2026-12-13-knowledge-layers.md`、`2026-12-18-knowledge-typed-ledger.md`、`2026-12-18-sequence-knowledge-projection.md`、`2026-12-22-fact-holder-single-concept.md`；`packages/knowledge/oh-story/shared/references/data/knowledge.schema.json`、`core.schema.json`、`world.module.schema.json`、`migration-map.json`；`packages/knowledge/oh-story/skills/story-proposal/references/data/tracking-event.schema.json`、`tracking-fact.schema.json`、`tracking-knowledge.schema.json`；`packages/knowledge/oh-story/shared/scripts/tracking-state.js`、`tracking-views.js`、`tracking-model.js`；`packages/knowledge/oh-story/skills/story-long-write/scripts/knowledge_report.js`、`writer-prompt-assembly.js`、`sequence_view.js`。
