# antqueen-faction-effects

最小合成 fixture，供 story-sim 的派系／世界觀效果（`faction:<id>.influence`、`world:<主題>.<段落>`）與 patch 交接測試使用。

- 出處：與本群其他 `antqueen-*` fixture 同源（蟻后世界觀的角色與場景語境）；內容是合成的，不是 `蟻后的前夜` 的節錄或刪節副本。
- 產生方式：以 `story-long-write/scripts/tracking_commit.js` 正式流程生成 checkpoint（第 0 章空書 → 一章交易帶派系快照 `演劇社`（influence 20）、世界觀快照 `校園`（institutions：學生會）與一個角色快照），再放入 `antqueen-tracking-replay` 的個人狀態 `tracking/personal/d14a0345d6a41c15.json` 與一章手寫正文。
- overlay：`.story/story-sim/events.json` 帶三個事件：`evt-faction-shift`（選項效果 `{"faction:b8c2579a1cd4e781.influence": 5}`）、`evt-faction-claim`（刻意非法的派系欄位 `stance`，供未知效果錯誤路徑測試）、`evt-world-shift`（選項效果 `{"world:0939a8d2b594c0f7.institutions": "話劇社"}`）。
- 性質：checkpoint 形态（活狀態在條目檔），`tracking_commit.js check --strict` 必須保持 exit 0；派系與世界觀效果只產 patch，本 fixture 的 `tracking/factions/` 與 `tracking/world/` 內容在測試前後必須逐字節相同。

## 2026-12-20 重建（fixture-rebuild）

- 個人狀態移除 `secrets` 欄位（現行 `$defs.Character.State` 無此欄）。
- 派生視圖缺檔（`tracking/characters/*.md`）由 `tracking_commit.js sync-views --apply`
  依主帳重建（4 檔），其後 `check --strict` exit 0、無 drift；派系與世界觀條目未動。
