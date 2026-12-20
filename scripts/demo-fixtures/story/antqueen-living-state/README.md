# antqueen-living-state

從 antqueen 群組的追蹤契約合成的最小 living-state fixture：兩個角色、一個派閥（立場與祕密）、一個世界觀（兩條事實，一未揭示一已揭示）、一筆伏筆、一筆時間線、一章正文與一份個人狀態。給 knowledge report 與 Snapshot 投影的單元測試用，不是正文刪節。

## 2026-12-20 重建（fixture-rebuild）

- 個人狀態 `tracking/personal/d14a0345d6a41c15.json` 移除 `secrets` 欄位：現行
  `$defs.Character.State` 沒有這個欄（派閥的 `secrets` 在主帳名冊層，不受影響），其餘未動。
- 派生視圖重跑 `tracking_commit.js check --strict`：exit 0、無 drift。

## 2026-12-20 合併（fixture-consolidation）

- 吸收已刪除的 `antqueen-faction-effects`：`.story/story-sim/events.json` 逐字搬入
  （`evt-faction-shift` 選項效果 `{"faction:b8c2579a1cd4e781.influence": 5}`、
  `evt-faction-claim` 刻意非法的 `stance` 欄位、`evt-world-shift` 選項效果
  `{"world:0939a8d2b594c0f7.institutions": "話劇社"}`）。兩本的派系 influence 20 與
  世界觀 institutions 起點本就相同，本檔是其嚴格超集（多兩個角色快照、伏筆、時間線
  與個人狀態）。效果交接測試與本檔原有測試同屬一個測試家族
  （`scripts/tests/demo-fixture-living-state.test.mjs`），測試前後
  `tracking/factions/` 與 `tracking/world/` 必須逐字節相同。
