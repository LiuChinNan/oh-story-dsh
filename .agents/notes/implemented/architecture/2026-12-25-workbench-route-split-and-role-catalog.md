# Agent Note: 工作台路由拆分與 Role 目錄對齊

Status: Implemented

## Problem

`packages/dsh-plugin/src/workspace-route.ts` 同時承擔 HTTP 分派、Session Realm 解析、創作路徑授權、檔案讀寫版本檢查、工作區列舉與 Tracking metadata 驗證，是 657 行的混合模組。`client/index.tsx` 也把檔案樹元件與整個工作台狀態綁在同一份 1632 行的檔案裡。另一方面，`packages/knowledge/oh-story/roles/` 與 `manifest.json` 已有 18 個 Role，但 `role-provider.ts` 與 `role-tool.ts` 只登記 8 個，導致新增 Role 無法由 `oh_story_role` 呼叫。

## Decision

一，把 Host 端工作台檔案責任拆成三個模組：`workspace-fs.ts` 擁有 Session Realm、路徑授權與 versioned read；`workspace-listing.ts` 擁有創作目錄列舉、書籍判定與 Tracking metadata 驗證；`workspace-route.ts` 只保留 HTTP handler、樣式表快取與 DSH route 註冊。`workspace-route.ts` 保留既有公開 re-export，呼叫端不必改寫。

二，把 `FileTreeNodes` 從 `client/index.tsx` 抽到 `client/file-tree-view.tsx`，讓檔案樹渲染與工作台狀態分離。元件 props 與畫面行為不變。

三，Role 目錄以 `manifest.json` 為準：`OH_STORY_ROLE_NAMES` 與 `roleTools` 補齊 18 個 Role，`role-provider.test.ts` 直接比對 manifest，避免再次出現「有檔案、沒登記」。所有既有 Role 的工具權限維持原樣。

四，Skill bridge 的文字跟上已落地的提案流程：`story-import` 改說 Step 2 產生逐章 `story-proposal` 項目、作者接受後才投影進 `chapters/`，並改列 `import_chapter_tracking.js --check/--apply`；一般 bridge 不再寫死 Role 數量。

## Alternatives considered

- 只搬函式到檔案底部：拒絕。`workspace-route.ts` 仍是混合模組，下一次修改仍要跨 HTTP 與檔案系統兩層閱讀。
- 由 manifest 在執行期動態產生 Role enum：暫不採用。`roleToolFilter` 是同步函式，且 frontmatter 工具對應需要明確映射；目前以 manifest 對齊測試守住清單，等 Role 數量再增長時再評估執行期解析。
- 保留舊 bridge 文字：拒絕。舊文字要求直接複製正文並開 import window，與現行逐章提案車道相反。

## Consequences

- `workspace-route.ts` 的行數由 657 降到約 300；檔案系統與列舉責任各有單一檔案，日後可分別測試。
- 新增 `workspace-fs.ts`、`workspace-listing.ts` 與 `client/file-tree-view.tsx`；AEL 的 component glob 已涵蓋，不需要新 component。
- `oh_story_role` 現在可呼叫 manifest 中的 18 個 Role；`skill-provider.test.ts`、`role-tool.test.ts`、`role-provider.test.ts` 與 verifier lock 同步更新。
- 行為維持不變的部分以既有 304 個 plugin 測試與 typecheck 驗證；另以 `pnpm verify:portable` 驗證資產、release 與 build。

## Verification

`pnpm --filter @oh-story/dsh test`：32 個測試檔、304 個測試通過。`pnpm --filter @oh-story/dsh typecheck`：exit 0。`pnpm verify:portable`：exit 0（含 15 個 release 測試、304 個 plugin 測試與 build）。`ael check --strict --depth`：在 `ael lock` 更新 verifier 內容 hash 並提交後重跑，結果記於本次提交後的驗證。
