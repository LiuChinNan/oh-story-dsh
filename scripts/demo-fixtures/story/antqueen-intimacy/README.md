# antqueen-intimacy：精簡成人向語彙

從《蟻后的前夜》的核心技能分類節錄的成人向語彙與角色設定。內容維持非露骨，所有涉及親密的角色都是成年虛構角色。

- `catalog/intimacy-profiles.json`：`Catalog.IntimacyDocument`，含四個軸（感官、交換、禁忌、展演）與兩份 profile，整份帶 `adult_only` 與 `min_age: 18`。
- `settings/characters/淺倉悠真.json`：`Character.Profile`，含 `body`、`sexual` 與 18 歲的 identity。
- `tracking/personal/d14a0345d6a41c15.json`：`Character.State`，帶同一份 `sexual` 段落（檔名是角色 x-tag，不是顯示名）。

驗證：`node --test scripts/tests/demo-fixture-intimacy.test.mjs`。測試會驗 schema、成年門檻，並確認 17 歲會被 `adultAgeFindings` 擋下。

## 2026-12-20 重建（fixture-rebuild）

- 個人狀態移除 `secrets` 欄位：現行 `$defs.Character.State` 沒有這個欄（知情歸 `tracking-knowledge`／`tracking-secret` 層），其餘欄位未動，並已按現行 schema 重驗通過。
