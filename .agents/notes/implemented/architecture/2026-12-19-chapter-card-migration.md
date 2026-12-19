# Agent Note: 刪除 chapter-card 與 beat-map 的遷移計畫

Status: Proposed

相關：`2026-12-19-paragraph-span-and-chapter-cut.md`（span 與切點模型）、`2026-12-19-json-as-hint-layers.md`（硬層／軟層）、`2026-12-19-detailed-outline-pipeline.md`（beat → shot → merge）。

## Problem

章卡與 beat-map 同時持有細綱的計畫、章的分派與已寫狀態，重切章節時會漂移。目標是刪掉兩者，讓 `Sequence` 是細綱正本、`chapter-cuts` 是切點、tracking 是已寫事實、正文只帶段落 span。但引用面有三十多個 tracked 檔與十幾個測試，不能一次盲刪。

已落地的容器：`oh-story/chapter-cuts/v1`（`cut_id`、`chapter`、`beat_ids`、`status`）與 `core.Status`。span 契約的純驗證器 `span_contract.js` 已完成。

## Proposal

目標模型：

- `Sequence`：`timeline[]`（`TimeSpan` 加 beat）、平坦 `beats[]`（兩層，子 beat 用 `parent_id`，欄位含 `beat`、`turn`、`reveal`、`term_slug`、`sensation`、`declared`、`forbidden`、`priority`、`source`、`story_time`）、`scenes[]`（`viewpoint_id`、`place_slug`、`present_ids`、`intimate_plan`、`storyboard` 戳記）。
- `chapter-cuts`：切點與 `status`。
- tracking：字數 `md5`、成人記錄的 `intimate` attribute。
- 正文：每段 `<span x-beat x-pov>`，跨章用 `x-flashback`。
- 刪除：`chapter-card`、`beat-map`。

分批，每批都要相關測試與 `ael check --strict --depth` 綠燈才提交：

1. 盤點（本次 fixer，唯讀）：每個消費端讀哪些欄位、誰是寫入端、哪個欄位最多人用。
2. Beat 正本：把 `ChapterCard.Beat` 移到 `Sequence`（或 `narrative` 片段），加 `parent_id`，同時更新所有引用端，不留別名。
3. 章級投影：`project-storyboard.js` 與 `check-storyboard-projection.js` 改讀 `Sequence` 的 stamp／roster，不再讀章卡。
4. beat-map 拆除：`declared`／`forbidden` 搬到 beat；刪段落範圍；改 `beat_contract.js`、adopt 與 preflight。
5. 成人記錄：`ChapterCard.IntimateRecord` 改成 tracking 章記錄的 `intimate` attribute。
6. 其餘章卡段落（`goal`、`summary`、`emotion`、`hook`、`core_events`、`stage`、`stop_point`、`word_range`、`review_id`、`notes`）投影到 `Sequence.Scene`，刪章卡 schema 與 target registry／migration map 的條目。
7. fixture、文件、kinds 清單收尾，跑完整驗證。

## Inventory (fixer, read-only)

- 最多消費的欄位是 `sections.beats`（含 `$defs.ChapterCard.Beat`）：23 個 fixture 檔，加 runtime `writer-prompt-assembly.js:98`、`proposal-adopt.js:43-44`、`outline_migrate.js:581`，再加 6 個測試檔。第二是 `sections.cast`（23 fixture、2 runtime、2 test）。
- 會寫章卡或 beat-map 的高風險檔：`outline_migrate.js:493-639`（整個 Markdown 章綱生出章卡，含 `:548`、`:618` 寫 cast）、`project-storyboard.js:91-93`（寫 stamp 與 cast）、`proposal-adopt.js:126-136` 加 `targets.js:101-105`（accept 時 merge 段落進章卡）、`build-adult-template-doc.mjs:24-25` 與 `build-api-diagrams.mjs:126`（生成文件）。
- 拿掉 `sections.cast` 或 `sections.storyboard` 會壞：`check-storyboard-projection.js:88,99`（七條 blocking 全建立在這兩者）、`project-storyboard.js:91,93`、`storyboard-projection`／`storyboard-projector`／`chapter-card-storyboard`／`schema-consistency:215` 測試、`antqueen-storyboard` 的 `chapter-008.json`，以及 23 個帶 cast 的 fixture。
- 循環風險：現存 `sequence.schema.json:179 → chapter-card#/$defs/ChapterCard.IntimatePlan`。若先把 Beat 搬進 sequence，而章卡仍反向引用 sequence，就是跨檔循環；`schema-modules.json` 不管這兩份 kind 文件，`check:modules` 不會擋。實務順序必須先搬 `IntimatePlan`／`IntimateRecord`／`AdultConsent`（到 `intimacy.module` 或 core），再搬 Beat，最後刪檔。
- `schema-id-identities.json:33` 登記 `chapter-card#$.id` 是已核准的 external id（章號）；刪 kind 前要先決定切點是否沿用，`record-chapter-identity.test.mjs:38-39` 要求它存在。

因此批次順序調整為：2 先搬成人三段（解循環），3 搬 Beat 加 timeline，4 章級 stamp／cast 改讀 Sequence，5 拆 beat-map，6 其餘章卡段落，7 收尾。

## Alternatives considered

- 一次全刪：最快，但 36 個引用端無法在同一個可審的改動內驗證。
- 先建兼容層：repo 規則不允許，且會製造第二個來源。
- 保留薄章卡：仍是第二個家，已否決。

## Risks

- `ChapterCard.Beat` 若移進 `sequence.schema.json`，而 `sequence` 又 `$ref` 章卡的 `IntimatePlan`，會形成跨檔循環；應放 `narrative` 片段或先把 `IntimatePlan` 移出。
- 遷移期間兩份來源並存，若某批只改一半，測試會看似綠燈卻有第二份事實。每批必須同時切換讀與寫。
- `migration-map.json`、`target-registry.md` 與 demo fixtures 容易漏改。
- 正文重切與改寫若沒分開，會丟掉已驗收的內容。

## Verification

- 每批：受影響的 `node --test` 全過、`ael check --strict --depth` 綠燈、`assets:check:shared` 乾淨（有共用資產時）。
- 第 3 批後：第 8 章 fixture 的投影仍與人工版本一致。
- 最後一批：`pnpm verify` 全綠，且 `git grep chapter-card` 在程式中為零（只剩歷史筆記）。

## Progress

- 5a 完成（`ddb6ad4`）：`Beat.Intent`、`Beat.declared`、`Beat.forbidden` 進 narrative 片段。
- 5b 進行中：執行期由 fixer 改成「Sequence beat 加正文 span」，刪 `beat-map`；schema 與文件由協調者收尾。
- 若 5b 無法一次切完 adopt 與 writer prompt，5c 接著做，不留雙來源。

## Field destinations (proposal for batch 6)

章卡剩下的欄位依「通用容器優先」分派，不新增文件：

- `ChapterCut`（每章一份）：`display_name`（原 `title`）、`word_range`、`word_basis`、`stop_point`、`hook`、`stage`、`notes`、`review_id`、`cast`、`storyboard`、`status`。
- `Sequence.Scene`（每格）：`summary`、`emotion`、`core_events`、`foreshadow`、`triggers_before`、`triggers_after`；`goal` 併入 `Dramatic.want`；`beats` 由 `Sequence.beats` 承接。
- `Sequence` 根：`beats`、`timeline`、`scenes`。
- `tracking`：`intimate` 記錄、字數 `md5`。
- `chapter-card`：刪除。

待確認：`review_id` 與 `notes` 要掛在切點，還是跟審核帳本一起留在 tracking？其餘映射若無反對，下一批就照它切。

來源：`e55ef60`（章級欄位分流）、`01efcd4`（移除章卡 target）、`4cf691e`（刪除 chapter-card kind）。成人記錄 `Intimacy.Record` 的文件落點仍待製作人決定。
