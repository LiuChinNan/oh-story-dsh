# Agent Note: 工作台目錄契約由 layout.js 生成

Status: Implemented

## Problem

`2026-12-04-english-story-layout` 的 Problem 說目錄形狀被編碼多次。書內腳本那一側已收斂：`shared/scripts/layout.js` 是唯一進版控的正本，各 skill 的副本由 `shared/manifest.json` 散發且不進版控。但 DSH 外掛的 `packages/dsh-plugin/src/creative-paths.ts` 仍手寫同一組家族（`chapters`、`outline`、`settings`、`short story` 檔名、`settings` 子目錄、書級檔名），與 `layout.js` 靠人工同步。兩邊一旦漂移，工作台就看不到某個目錄，而沒有測試會紅。

## Decision

`layout.js` 新增 `WORKBENCH_CONTRACT`，把外掛需要的四個家族（`storyDirectoryFamilies`、`shortStoryFileFamilies`、`settingsSubdirectoryFamilies`、`bookFileFamilies`）由既有常數組出，缺的 `references`／`scans`／`covers`／`illustrations` 放在 `WORKBENCH_EXTRA_DIRS`。

`scripts/sync-layout-contract.mjs` 是唯一寫入者：它 require `layout.js`，生成 `packages/dsh-plugin/src/creative-paths.contract.generated.ts`。`creative-paths.ts` 只 import 並 re-export，不再持有字面。`pnpm layout:contract:check` 在漂移時退出 1，`scripts/tests/layout-contract-sync.test.mjs` 把它接進 `pnpm test:scripts`。

第二批把編號檔名也收進來：`layout.js` 新增 `SPEC_NAME_TEMPLATES`（`{n}` 單號、`{a}-{b}` 區間、`{n:03}` 補零、`digits` 最大位數），生成器輸出 `OH_CHAPTER_OUTLINE_PATTERNS` 與 `OH_VOLUME_OUTLINE_PATTERNS`，`story-flow-state.ts` 改用它們，不再手寫正則。第三批把 `specName()` 的 volume／chapterOutline 分支改成同一份樣板填值（`fillTemplate`），補零寫在樣板裡，行為由 `creative-layout.test.mjs` 的「writes every spec language with its own padding」鎖住。

## Alternatives considered

- 把契約抽成 JSON 並散發到每個 skill 的 `scripts/`：`layout.js` 的副本在各自目錄執行，JSON 也要跟著複製，等於多一份生成物；且要改 `manifest.json` 與 `.gitignore`。收益相同、面積更大，不採。
- 保留手寫常數，只加跨端契約測試：測試能抓到漂移，但形狀仍有兩份真相，新增方言要改兩處。只治症狀。
- 讓外掛直接 import 知識樹的 `layout.js`：`tsconfig.build.json` 的 `rootDir` 是 `src`，跨出會讓宣告輸出失敗，且外掛與 skill 是不同的出貨單元。不採。

## Consequences

- 新增一個工作台目錄或舊名，只改 `layout.js` 一處，再跑 `pnpm layout:contract`。
- 生成檔進版控，必須在 commit 前是同步的；`layout:contract:check` 與 `test:scripts` 會擋。
- `layout.js` 開始攜帶外掛專屬概念（`covers`、`scans` 等）；這是把「同一份形狀」放在同一處的代價，用 `WORKBENCH_EXTRA_DIRS` 隔開書目錄與工作台目錄。
- `artifact-layout.md` 第九節記錄生成關係；story-setup 的鏡像已同步。

## Verification

- `node scripts/sync-layout-contract.mjs --check` 退出 0（生成後）。
- `node --test scripts/tests/layout-contract-sync.test.mjs` 1 項全過。
- `node --test scripts/tests/creative-layout.test.mjs scripts/tests/shared-consumers.test.mjs scripts/tests/artifact-layout-coverage.test.mjs` 14 項全過。
- `packages/dsh-plugin`：`tsc --noEmit` 退出 0；`vitest run` 32 檔 304 項全過。
