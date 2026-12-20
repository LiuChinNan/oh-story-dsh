# antqueen-checkpoint

最小合成 checkpoint fixture，供單元測試當基底書（取代 356K 的 `蟻后的前夜` 作測試基底）。

- 出處：與本群其他 `antqueen-*` fixture 同源（蟻后世界觀的角色與場景語境），但內容是合成的，不是 `蟻后的前夜` 的節錄或刪節副本。
- 產生方式：以 `story-long-write/scripts/tracking_commit.js` 正式流程生成：`initialize`（兩位角色、第 0 章）→ `draftTransaction` + `applyTransaction`（一章：伏筆 F001、時間線事件 E001、派系 演劇社、世界 校園、一個角色快照變化）→ 手寫一章正文 `chapters/第001章_起點.md`。
- 內容：`tracking/`（checkpoint 底账 `_tracking-state.json` + manifest、characters/factions/foreshadow/timeline/world 條目檔、派生視圖、records/ch-001.md）與 `chapters/`。
- 性質：checkpoint 形态（活狀態在條目檔，底账不帶 content maps），`tracking_commit.js check --strict` 必須保持 exit 0。
- 限制：只保證結構契約最小可用，不承載任何正文語料；正文只有一段示例，不是刪節的小說。

## 2026-12-20 重建（fixture-rebuild）

- 派生視圖與條目檔曾與主帳漂移（`context.md` 不同步、角色 `.md` 視圖缺檔，
  `check --strict` 報錯）；改由 `tracking_commit.js sync-views --apply` 依主帳重建
  （7 檔：條目檔 slug 轉為 id、`.md` 視圖補齊、manifest md5 同步），
  其後 `check --strict` exit 0、無 drift。內容未手改。
