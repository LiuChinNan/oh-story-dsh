# Agent Note: Cut 作為 Volume 的剪接單位

Status: proposed

## Problem

專案的領域描述有 `Outline-Vol%d-Cut`，但模型裡沒有對應的 class。現況是三個不對稱的片段：

- `scene-plan.sections.cuts` 只是一個字串陣列，描述為「剪接點或轉場」。
- `chapter-card.sections.beats` 是 `ChapterCard.Beat`，最小轉變單位，但它屬於章卡，不是卷。
- `volume-outline.sections.event_plan` 與 `VolumeOutline.EventSlot` 是十二格排程，欄位是 `month`、`score`、`slot_status`，描述的是排程格，不是敘事上的一刀。

R-18 也沒有附著點：`ChapterCard.IntimateScene` 在章卡層，`Intimacy.*` 在角色層，中間缺一個可以承載「這一刀是親密場景」的單位。

## Proposal

在 `volume-outline.schema.json` 新增 `VolumeOutline.Cut`，並在 `sections` 加一個選用的 `cuts` 陣列：

- `id`（Slug）、`chapter`（ChapterNumber）、`order`（整數，從 1 起）、`summary`（Text）為必填。
- `beat_ids`、`scene_id`、`viewpoint_id`（Ref）、`place_id`（Slug）把 Cut 接到章卡、場景、視點與地點。
- `intimate` 指向 `oh-story/chapter-card/v1#/$defs/ChapterCard.IntimateScene`：R-18 是 Cut 的選用面向，不是另一個 root。
- `rejection` 重用 core 的 `Rejection`：被否決的 Cut 保留原文與理由，下一次生成前注入。
- `allOf` 引用 core 的 `Dramatic`，以 `unevaluatedProperties: false` 關閉。

Cut 不放進 core：它只被 Volume 這個 aggregate 使用，放進 universal kernel 只會讓所有 consumer 多背一個型別。它不是獨立 aggregate：沒有自己的檔案與生命週期，是 `Volume.Plan` 的一部分。

## Alternatives considered

- 放進 core：拒絕。只有 volume outline 使用，會擴大所有 skill 的共用語彙。
- 做成 root aggregate：拒絕。Cut 沒有獨立檔案、版本或生命週期，是 Volume 的 part。
- 重用 `VolumeOutline.EventSlot`：拒絕。EventSlot 有 `month`、`score`、`slot_status`，回答「這格排哪個事件」，不回答「這一刀是什麼」。
- 讓 R-18 成為獨立 root：拒絕，與專案的 aspect 模型相反；成人向是 Cut 與 Character 的 addon。

## Risks

- 欄位是第一版，可能不足以描述真正的分鏡；`shot`、`duration`、`transition` 等欄位等有實際需求再加。
- `intimate` 跨檔引用 `chapter-card`；兩者同在 story-proposal，部署時不會缺檔，但其他 skill 若要用 Cut 就必須同時帶上 chapter-card。
- `order` 與陣列位置重複表達順序；刻意保留 `order`，讓重新排序不必依賴陣列索引。

## Verification

`node --test scripts/tests/volume-outline-cut.test.mjs`：7 pass。另通過 `test:schemas`、`test:schema-consistency`、`test:json-schema`、`test:proposal`（42 pass）、`test:outline-migrate`（10 pass）、`pnpm lint` 與 `ael check --strict --depth`（0 errors）。

來源：本次對話的領域模型討論（2026-12-16）。
