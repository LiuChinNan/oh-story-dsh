# antqueen-faction-effects

最小合成 fixture，供 story-sim 的派系效果（`faction:<id>.influence`）與 patch 交接測試使用。

- 出處：與本群其他 `antqueen-*` fixture 同源（蟻后世界觀的角色與場景語境）；內容是合成的，不是 `蟻后的前夜` 的節錄或刪節副本。
- 產生方式：以 `story-long-write/scripts/tracking_commit.js` 正式流程生成 checkpoint（第 0 章空書 → 一章交易帶派系快照 `演劇社`（influence 20）與一個角色快照），再放入 `antqueen-tracking-replay` 的個人狀態 `tracking/personal/asakura-yuma.json` 與一章手寫正文。
- overlay：`.story/story-sim/events.json` 帶一個事件 `evt-faction-shift`，其選項效果為 `{"faction:演劇社.influence": 5}`。
- 性質：checkpoint 形态（活狀態在條目檔），`tracking_commit.js check --strict` 必須保持 exit 0；派系效果只產 patch，本 fixture 的 `tracking/factions/` 內容在測試前後必須逐字節相同。
