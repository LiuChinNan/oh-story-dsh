# Agent Note: Cut 作為 Volume 的剪接單位

相關：2026-12-16 的 B 決定把 Cut 併入 Sequence，Cut 不再是獨立型別；見 `.agents/notes/proposed/architecture/2026-12-16-schema-context-map.md`。

Status: rejected

## Problem

專案的領域描述有 `Outline-Vol%d-Cut`，但模型裡沒有對應的 class。現況是三個不對稱的片段：

- `scene-plan.sections.cuts` 只是一個字串陣列，描述為「剪接點或轉場」。
- `chapter-card.sections.beats` 是 `ChapterCard.Beat`，最小轉變單位，但它屬於章卡，不是卷。
- `volume-outline.sections.event_plan` 與 `VolumeOutline.EventSlot` 是十二格排程，欄位是 `month`、`score`、`slot_status`，描述的是排程格，不是敘事上的一刀。

R-18 的同意與警告住在章卡的 `scene` 屬性，`Intimacy.*` 在角色層。Cut 不需要再帶一份，否則就是下層重複上層的 attribute。

## Proposal

在 `volume-outline.schema.json` 新增 `VolumeOutline.Cut`，並在 `sections` 加一個選用的 `cuts` 陣列：

- `id`（Slug）、`chapter`（ChapterNumber）、`order`（整數，從 1 起）、`summary`（Text）為必填。
- `beat_ids`、`scene_id`、`viewpoint_id`（Ref）、`place_id`（Slug）把 Cut 接到章卡、場景、視點與地點。
- `intimate`：成人向的屬性群（`ChapterCard.IntimateNote`），與章卡的 `scene` 共用同一個型別。欄位有 consent、warnings、orgasm、aftercare、narrative_function、direction、phase、tags、depiction、note；可列舉的值是自由字串，舊 enum 值只留在描述當例子。Cut 是計畫，Chapter 是記錄，形狀相同、來源不同。
- `rejection` 重用 core 的 `Rejection`：被否決的 Cut 保留原文與理由，下一次生成前注入。
- `allOf` 引用 core 的 `Dramatic`，以 `unevaluatedProperties: false` 關閉。

2026-12-16 決定 B：Cut 併入 Sequence。Sequence 是 aggregate root，擁有 scenes（原 Cut 的欄位）；Volume 只以 `sequence_ids` 引用 Sequence，是 id-only 的弱連結，不複製內容。Cut 不再是一個獨立型別，也不放進 core。

## Alternatives considered

- 放進 core：拒絕。只有 volume outline 使用，會擴大所有 skill 的共用語彙。
- 做成 root aggregate：拒絕。Cut 沒有獨立檔案、版本或生命週期，是 Volume 的 part。
- 重用 `VolumeOutline.EventSlot`：拒絕。EventSlot 有 `month`、`score`、`slot_status`，回答「這格排哪個事件」，不回答「這一刀是什麼」。
- 讓 R-18 成為獨立 root：拒絕，與專案的 aspect 模型相反；成人向是 Character 與 Chapter 的 aspect，不是 Cut 的。

## Risks

- 欄位是第一版，可能不足以描述真正的分鏡；`shot`、`duration`、`transition` 等欄位等有實際需求再加。
- Cut 與 Chapter 都碰成人向，但層次不同：Cut 是開放字串的計畫提示，Chapter 是帶同意與警告的記錄；同一份資料不要兩邊都存。若提示最後被證明沒有用，刪掉它，不要把提示升成記錄。
- B 的弱點：Sequence 的 scene 與 `ChapterCard` 都描述同一章，可能出現兩份權威。緩解：Sequence 只放規劃欄位（時間、視點、地點、beat ids、snapshot query），章卡放寫作欄位；同一個欄位只能有一邊擁有。
- `order` 與陣列位置重複表達順序；刻意保留 `order`，讓重新排序不必依賴陣列索引。

## Verification

`node --test scripts/tests/volume-outline-cut.test.mjs`：7 pass。另通過 `test:schemas`、`test:schema-consistency`、`test:json-schema`、`test:proposal`（42 pass）、`test:outline-migrate`（10 pass）、`pnpm lint` 與 `ael check --strict --depth`（0 errors）。

來源：本次對話的領域模型討論（2026-12-16）。

被 `.agents/notes/implemented/architecture/2026-12-17-sequence-owns-cut-fields.md` 取代：Cut 的欄位由 Sequence.Scene 持有，scene-plan 不再接受 cuts。
