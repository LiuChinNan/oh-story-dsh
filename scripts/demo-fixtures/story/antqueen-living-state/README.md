# antqueen-living-state

從 antqueen 群組的追蹤契約合成的最小 living-state fixture：兩個角色、一個派閥（立場與祕密）、一個世界觀（兩條事實，一未揭示一已揭示）、一筆伏筆、一筆時間線、一章正文與一份個人狀態。給 knowledge report 與 Snapshot 投影的單元測試用，不是正文刪節。

## 2026-12-20 重建（fixture-rebuild）

- 個人狀態 `tracking/personal/d14a0345d6a41c15.json` 移除 `secrets` 欄位：現行
  `$defs.Character.State` 沒有這個欄（派閥的 `secrets` 在主帳名冊層，不受影響），其餘未動。
- 派生視圖重跑 `tracking_commit.js check --strict`：exit 0、無 drift。
