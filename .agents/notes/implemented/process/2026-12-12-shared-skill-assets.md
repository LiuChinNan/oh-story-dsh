# Agent Note: Skill 共用腳本的單一來源

Status: Implemented

## Problem

skill 是獨立部署的：每個 skill 目錄會被整份複製到宿主，執行時不能讀另一個 skill 的檔案。共用腳本因此必須在每個 consumer 各留一份。目前 `layout.js` 有 8 份完全相同的副本（hash `181225618695…`），`fs-safe.js` 有 2 份（hash `b89f3f79a98e…`）。沒有單一來源時，改一份就會漂移；既有的做法是零散的哈希測試，只覆蓋被寫到的那幾份。

## Proposal

- 單一來源：`packages/knowledge/oh-story/shared/scripts/`。這不是 skill，不會被部署，也不進 `manifest.json` 的 skills 清單。
- `shared/manifest.json` 宣告每個 asset 的 consumer 清單。只複製給真正使用它的 skill，不複製給全部 skill。
- `scripts/sync-shared-assets.mjs` 是唯一寫入者：預設乾跑；`--check` 在漂移、缺副本或有未登記的孤兒副本時退出 1；`--apply` 從來源覆蓋 consumer。
- `pnpm assets:check:shared` 接進 `pnpm verify`；`pnpm assets:sync:shared` 供維護者使用。
- 新增 consumer 時先改 manifest，再跑 `--apply`；漏登記會被 orphan 檢查抓到。

## 長期規則

- 新 consumer 先登記 `shared/manifest.json`，再跑 `pnpm assets:sync:shared`。
- 不把共用腳本複製給沒有使用的 skill。
- `shared/` 不是 skill，不進 `manifest.json` 的 skills 清單。

## Alternatives considered

- 全部 skill 都放一份：大多數 skill 不需要，會增加部署體積與漂移面。
- 執行時讀共用目錄：skill 獨立部署，宿主可能只裝其中一個，會壞。
- symlink 到共用目錄：部署與跨平台不保證跟隨，既有遷移規則也只報告 symlink 不改。
- 發成 npm 套件：部署是檔案複製，不是 npm install，最後還是要 bundled copy；多一層打包複雜度。
- 合併成一個大 skill：違反 skill 邊界與使用者的多 skill 方向。

## Risks

- 副本仍是副本：`--check` 只能保證現在一致，不能阻止有人手改後不跑檢查；已接進 verify。
- manifest 可能漏列新 skill；orphan 檢查會抓「有副本但未登記」，但抓不到「應該有副本卻完全沒有」——那要靠新 skill 的作者先宣告。
- `shared/` 若被誤當成 skill 部署會多一份；目前 indexer 只掃 `skills/` 與 `roles/`，不在其中。

## Verification

2026-12-16 對帳：`shared/manifest.json` 是 consumer 登記，`scripts/sync-shared-assets.mjs --check` 與 `pnpm assets:check:shared` 都 exit 0；`--apply` 是唯一寫入者。

來源：本次工作區變更；`packages/knowledge/oh-story/shared/manifest.json`、`scripts/sync-shared-assets.mjs`、`package.json`。
