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
