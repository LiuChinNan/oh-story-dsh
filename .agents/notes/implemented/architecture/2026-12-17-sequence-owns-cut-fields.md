# Agent Note: Cut 欄位由 Sequence.Scene 持有

Status: implemented

## Problem

領域描述有 `Outline-Vol%d-Cut`，但模型裡同時出現三個描述剪接的地方：

- 卷綱沒有 Cut：`VolumeOutline.Cut` 只在 proposed 筆記裡被提出，卷綱現在只有 `sections.sequence_ids`。
- `Sequence.Scene` 持有場景格的 `chapter`、`order`、`summary`、`beat_ids`、`scene_id`、`viewpoint_id`、`place_slug`、`time_span`、`snapshot_query`、`intimate_plan`、`rejection`、`triggers_before`、`triggers_after` 與 `storyboard` 投影。
- `scene-plan.sections.cuts` 仍是 `array<string>`，沒有 id、沒有 order，也沒有任何程式讀它；只有 `outline_migrate.js` 把 Markdown 的「剪接／轉場」段落寫進去。
- 分鏡的 `Storyboard` 另有鏡的 `cut_to`，那是剪接的原始事實。

依所有權矩陣，同一個內容欄位只能有一個 owner。`cuts` 是第三個描述同一件事卻什麼都不擁有的地方，而且 `cut` 同時指 Sequence 的場景格與 scene-plan 的一句轉場，違反 one word one concept。

## Decision

Cut 不是 entity，是兩個鏡頭或兩個場景之間的邊；它沒有獨立 id、檔案、版本或生命週期，所以不建立 `Cut` 型別，也不放進 core。`Sequence` 是 aggregate root，`Sequence.Scene` 是它的 part，擁有原 Cut 的規劃欄位；`Volume` 只以 `sections.sequence_ids` 做 id-only 弱連結。

`scene-plan.sections.cuts` 移除。Markdown 的「剪接／轉場」段落不再被映射成欄位，`outline_migrate.js` 讓它們落入既有的 `sections.notes.text`，與其他未對應內容同一個落腳處。`field-glossary.json` 與 shared 的 `migration-map.json` 同步移除 `cuts`。

## Alternatives considered

- 保留並改名 `transitions`：拒絕。欄位仍是無身分的字串，仍是 `Storyboard.cut_to` 之外的第二份權威；沒有 consumer 就不留。
- 把 `cuts` 改成指向 `Sequence.Scene` 的 typed ref：拒絕。現在沒有 join 的需求，也沒有讀取端；先加型別是預防性抽象。
- 把 Cut 放進 core 或做成 root aggregate：拒絕。只有局部使用，且沒有獨立生命週期。

## Consequences

- 既有書的 scene-plan JSON 若含 `cuts`，會因 `additionalProperties: false` 而驗證失敗；需要一次性把內容搬進 `notes.text`。這是刻意的契約縮小，不保留兼容欄位。
- 轉場散文從結構化欄位變成備註，可讀性略降，但不再製造第二個權威。
- `cut` 的語彙回到 Sequence 與 Storyboard 兩處，各有明確身分。
- 生成出來的 skill 副本（`.gitignore` 的 `skills/*/references/data/migration-map.json`）由同步流程重建，不進版控；shared 的正本才是被提交的來源。

## Verification

RED：先把 `scripts/tests/outline-migrate.test.mjs` 的期望改成 `plan.sections.cuts === undefined` 與 `plan.sections.notes.text === "## 剪接\n- 信的特寫切到臉"`，在未改程式前失敗，失敗訊息是 `+ [ '信的特寫切到臉' ] - undefined`，確認是缺少目標行為而不是測試壞掉。

GREEN：

```
node --test scripts/tests/outline-migrate.test.mjs
# tests 12, pass 12, fail 0
node --test scripts/tests/oh-story-schemas.test.mjs scripts/tests/schema-consistency.test.mjs scripts/tests/json-schema.test.mjs scripts/tests/proposal.test.mjs scripts/tests/migration-audit.test.mjs
# tests 80, pass 80, fail 0
pnpm lint
# exit 0（只有 Node engine 版本警告）
ael check --strict --depth
# 0 errors, 0 warnings
```

來源：2026-12-16 領域模型討論；`.agents/notes/rejected/feature/2026-12-16-cut-entity.md`。
