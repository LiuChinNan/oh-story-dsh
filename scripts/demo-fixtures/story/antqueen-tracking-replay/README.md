# antqueen-tracking-replay：完整 delta 重播

從《蟻后的前夜》第 008、009、012 章的內容做的一條角色變化線。它不是完整主帳，只放重播需要的最小資料。

- `settings/characters/asakura-yuma.json`：角色 Profile。
- `tracking/personal/d14a0345d6a41c15.json`：第 7 章為止的 `Character.State`（檔名是角色 x-tag，`character_slug` 才是 `asakura-yuma`）。
- `tracking/changes.json`：`Character.DeltaLog`，依章節排序的三筆 delta（set、add、remove）。

驗證：`node --test scripts/tests/demo-fixture-tracking-replay.test.mjs`。測試會在章節邊界重播，確認後面的 delta 不會提前出現、remove 只拿掉被點名的那一筆，且原始狀態不被改動。

## 2026-12-20 重建（fixture-rebuild）

- 個人狀態移除 `secrets` 欄位（現行 `$defs.Character.State` 無此欄），其餘欄位未動。
- README 修正個人狀態檔名為角色 x-tag。
- 測試的 `Character.Profile`／`Character.State`／`Character.DeltaLog` 驗證改綁到擁有它們的
  `oh-story/module/character/v1`（原本指向 core 不存在的 `$defs`，斷言空轉），現為真驗證。
