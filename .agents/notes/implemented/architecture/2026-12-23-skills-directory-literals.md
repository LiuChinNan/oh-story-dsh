# Agent Note: 書內腳本不再自帶目錄字面

Status: Implemented

## Problem

`artifact-layout.md` 宣告目錄形狀只有一份權威，但幾個進版控的 skill 腳本仍自己持有名字：`style-whitelist.js` 用 `basename(parent) === '正文'` 判斷書根，英文樹的 `chapters/` 不命中，書根會算成章節資料夾；`check-outline-contract.js` 同時用 `layoutCore.resolveBookLayout` 與手寫的 `['outline','大纲','大綱']`；`check-assets.js` 手拼三個大綱候選；`writer-prompt-benchmark.js` 手拼 `拆文库` 與 `拆文报告.md`。同一知識散在多處，新增一個方言就得逐檔補。

## Decision

`layout.js` 新增 `bookDirectoryRole(name)`，回傳 `settings`／`outline`／`chapters`／`tracking`／`benchmarks`／`story` 或 `undefined`，讓呼叫端問語意問題而不是比對陣列。

呼叫端改用它或既有家族：`style-whitelist.js` 判 `chapters`；`check-outline-contract.js` 的 `resolveBookRoot` 判 `outline`；`check-assets.js` 用 `BOOK_DIRS.outline`；`writer-prompt-benchmark.js` 用 `WORKSPACE_DIRS.deconstructions` 與 `DECONSTRUCTION_FILES.report`。

`style-whitelist.js` 的消費者包含沒有 `layout.js` 的 story-deslop，因此 `shared/manifest.json` 把 `layout.js` 加為 story-deslop 的依賴；生成副本仍不進版控。

## Alternatives considered

- 只改已有 `layout.js` 的腳本，`style-whitelist.js` 維持獨立判斷：不用動 manifest，但它會繼續只認中文，英文書根仍錯。
- 在 `style-whitelist.js` 內另寫 `['chapters','正文'].includes`：少一個依賴，卻又是一個新的字面來源，與本決定的目的相反。

## Consequences

- story-deslop 的部署多一份 `layout.js`；`pnpm assets:check:shared` 與 `shared-consumers` 測試會守。
- `check-outline-contract.js` 的 `REF_DIR_PREFIX` 改由 `BOOK_DIRS`（排除 `.story`）與 `WORKSPACE_DIRS.deconstructions[0]` 組出，`读者笔记`／`筆記` 明列為非契約舊名 `NON_CONTRACT_REF_DIRS`；成員集合與改動前完全相同（以腳本逐名比對，missing 與 extra 皆為空）。
- `migrate-layout.js` 的舊名清單是遷移工具的核心資料，維持明列。

## Verification

- `node --check` 過五個改動腳本。
- `node scripts/sync-shared-assets.mjs --check` 退出 0；story-deslop 的 `layout.js` 與 shared 同 md5。
- `node --test`：creative-layout、story-assets-check、writer-prompt-benchmark、writer-prompt-memory 共 26 項全過；shared-consumers、book-lint、generated-assets-ignored 共 34 項全過；module-ownership／edges／context-labels 共 12 項全過。
