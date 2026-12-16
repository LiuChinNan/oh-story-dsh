# antqueen-tracking-replay：完整 delta 重播

從《蟻后的前夜》第 008、009、012 章的內容做的一條角色變化線。它不是完整主帳，只放重播需要的最小資料。

- `settings/characters/asakura-yuma.json`：角色 Profile。
- `tracking/personal/asakura-yuma.json`：第 7 章為止的 `Character.State`。
- `tracking/changes.json`：`Character.DeltaLog`，依章節排序的三筆 delta（set、add、remove）。

驗證：`node --test scripts/tests/demo-fixture-tracking-replay.test.mjs`。測試會在章節邊界重播，確認後面的 delta 不會提前出現、remove 只拿掉被點名的那一筆，且原始狀態不被改動。
