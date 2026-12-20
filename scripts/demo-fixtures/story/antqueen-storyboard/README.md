# antqueen-storyboard：端到端分鏡投影

一組最小的四層資料，全部取自《蟻后的前夜》第 008 章「教室走廊」：

- `outline/volume-01.json`：卷只以 `sequence_ids` 弱連結到 Sequence。
- `outline/sequence-001.json`：Sequence 的場景格記錄它投影自哪份分鏡與版本（`storyboard { id, revision }`）。
- `outline/storyboard-008.json`：分鏡是來源，擁有場、鏡與剪接。
- `outline/sequence-001.json`：分鏡投影格，帶 `present_ids` 與 `storyboard` 戳記。
- `outline/chapter-cuts.json`：第 8 章的切點，`cast` 與 `storyboard` 由 Sequence 投影。

驗證：`node --test scripts/tests/demo-fixture-storyboard.test.mjs`。測試會跑 `check-storyboard-projection.js`，確認切點列與分鏡同版，並在版本被改舊時要求檢查器報錯。

## 2026-12-20 合併（fixture-consolidation）

- 吸收已刪除的 `antqueen-narrative`：其 `outline/volume-01.json` 是來源書真實卷綱段落
  （章節範圍、卷次意圖、字數目標）的轉寫，逐字搬入本檔，只新增 `sequence_ids` 段落
  指向本檔的 `seq-001`，讓一具卷綱文件同時支撐「真實卷綱段落」與
  「Volume→Sequence→Storyboard→ChapterCut 四層印章」兩組斷言。本檔不是正文刪節。
