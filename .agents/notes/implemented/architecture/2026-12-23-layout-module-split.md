# Agent Note: layout.js 依職責拆成三模組

Status: Implemented

## Problem

`shared/scripts/layout.js` 一個檔案同時持有三種會獨立變動的東西：目錄與檔名資料、檔案系統解析與 config 合併、以及除錯 CLI。任一改動都要讀五百多行才找得到位置，且資料常數被解析邏輯包住，外掛生成器也只能從整個模組取用。

## Decision

拆成三檔，全部是 `shared/scripts/` 的正本並由 `shared/manifest.json` 散發：

- `layout-shape.js`：只放名字與形狀資料（`BOOK_DIRS`、`SUB_DIRS`、`SPEC_FILES`、`SPEC_NAME_TEMPLATES`、`WORKBENCH_CONTRACT` 等）與純函式 `pad`／`fillTemplate`／`specFileNames`，不碰檔案系統。
- `layout-resolver.js`：`fs`／`path` 解析、config 正規化與合併、`resolveBookLayout`、`bookDirectoryRole`、`specName` 等。
- `layout.js`：組合根，匯出 `{...shape, ...resolver}`，並保留 `main()` CLI。

呼叫端不變，仍只 require `layout.js`。manifest 與 `.gitignore` 同步新增兩個生成物；`story-deslop` 等 consumer 會多帶兩份副本。

## Alternatives considered

- 只把 CLI 抽出去：資料與解析仍混在同一檔，改善有限。
- 拆成更多檔（每種 resolve 一個模組）：目前解析器不到兩百行且共用同一組私有工具，過度切分。

## Consequences

- 部署面多兩份生成副本；`sync-shared-assets --check` 與 `shared-consumers` 測試會守。
- 任何 consumer 若漏帶 `layout-shape.js`／`layout-resolver.js`，`layout.js` 會在 require 時直接失敗，不會靜默；測試涵蓋共享樹。
- 生成器與 `creative-paths.contract.generated.ts` 不受影響，因為 `layout.js` 仍匯出 `WORKBENCH_CONTRACT` 與 `SPEC_NAME_TEMPLATES`。

## Verification

- `node --check` 過三檔；`node -e require(layout.js)` 匯出 30 個鍵，`bookDirectoryRole` 為 function。
- `sync-shared-assets --check` 退出 0；`layout:contract:check` 退出 0。
- `node --test`：creative-layout、shared-consumers、story-assets-check、writer-prompt-benchmark、book-lint 共 55 項全過；module 邊界 12 項全過。
- `packages/dsh-plugin`：`vitest run` 32 檔 304 項全過。
