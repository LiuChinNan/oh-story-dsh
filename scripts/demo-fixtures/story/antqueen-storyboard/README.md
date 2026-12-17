# antqueen-storyboard：端到端分鏡投影

一組最小的四層資料，全部取自《蟻后的前夜》第 008 章「教室走廊」：

- `outline/volume-01.json`：卷只以 `sequence_ids` 弱連結到 Sequence。
- `outline/sequence-001.json`：Sequence 的場景格記錄它投影自哪份分鏡與版本（`storyboard { id, revision }`）。
- `outline/storyboard-008.json`：分鏡是來源，擁有場、鏡與剪接。
- `outline/chapter-008.json`：章卡帶 `sections.storyboard { storyboard_slug, revision }` 與 `sections.cast`。

驗證：`node --test scripts/tests/demo-fixture-storyboard.test.mjs`。測試會跑 `check-storyboard-projection.js`，確認章卡與分鏡同版，並在版本被改舊時要求檢查器報錯。
