# antqueen-simulation：精簡模擬目錄

從《蟻后的前夜》的術語與第 008 章內容節錄的 story-sim 目錄，加上一份角色狀態。它不是完整目錄，只放每個型別一個例子。

- `catalog/traits.json`：三個 Trait 定義（`凝視加成`、`金槍不倒`、`修東西`）。
- `catalog/skills.json`：一個 Skill 定義（`觀察`）與兩個等級。
- `catalog/events.json`：一個事件（`走廊撿紙袋`），其選項的 `effects` 是 `rules` module 的 `Effects` 值物件。
- `tracking/personal/淺倉悠真.json`：一份 `Character.State`，引用目錄中的 trait 與 skill。

驗證：`node --test scripts/tests/demo-fixture-simulation.test.mjs`。
