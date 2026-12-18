# Agent Note: 插件只保留 oh-story 知識集

Status: Implemented

## Problem

`@oh-story/dsh` 同時打包 oh-story、drama、novel-to-game、video-recap 四套知識資產與四個工作台，維護面、測試面與 UI 面積都被攤薄；製作人要把 focus 收到 oh-story 單一創作工作台。

## Decision

插件只打包 `packages/knowledge/oh-story`。drama、novel-to-game、video-recap 三套知識資產與其同步／校驗工具鏈移除；`assets:check` 只跑 oh-story 索引，`demo` 只跑 story。同一輪也移除 client／server 的其他工作台程式碼、路由、工具、測試與文件，只保留通用工作台外殼與 oh-story 路徑。

## Alternatives considered

- 只停止打包、保留 UI 與程式碼：改動小，但留下沒有技能的空工作台。
- 一次同時刪知識資產與 UI：範圍最大，難以在單一提交驗證。

## Consequences

- `pnpm test:unit` 由 380 項降為 161 項，少掉的是已移除工作台的測試；oh-story 的 describe 全部保留。
- `plugin.css` 由 136 KB 降到 42 KB；原生煙霧測試由 3,233 行降到約 1,290 行。
- README、ARCHITECTURE、VALIDATION、CHANGELOG 與 package 描述已同步為 oh-story-only。
- `docs/images/` 的舊工作台截圖與 `CONTRIBUTING.md` 的四工作台說明已在 2026-12-19 收尾：五張已移除工作台的示意圖（`drama-canvas-workbench.png`、`drama-workbench-demo.gif`、`game-studio-compact.png`、`game-workbench-demo.gif`、`video-workbench-demo.gif`）刪除；`game-creative-canvas.png`、`game-creative-workbench.png`、`game-studio-jin-ping-mei.png`、`video-narrative-canvas.png`、`video-narrative-workbench.png` 留下，因為 `.agents/notes/` 的歷史決策笔记仍引用它們，刪掉會斷掉笔记的證據連結。`AGENTS.md` 沒有四工作台殘留。
- 同一輪把殘留的舊工作台字樣與過期數字清掉：`workbench-settings-panel.tsx` 的模型／API 說明不再指向已不存在的短劇與視頻工作台「製作詳情」，改指 `story-cover`／`story-illustrate`；`workspace-route.ts` 的媒體錯誤訊息不再寫「短劇媒體文件」；`DESIGN.md` 按當前單一工作台重寫（含流程總覽、流程預設、提案門檻、無障礙與窄屏的實際行為，逐條指向源碼）；README 三份的 `Node.js 18+` 改成與 `engines.node` 一致的 24；`CONTRIBUTING.md` 的 Python 理由不再寫「上游 Drama Skills 自測」，演示圖由「四張動圖」改為實際的一張。三份 README 與插件 README 另補上「打開書先看到工作台總覽」的說明，因為那是現行的第一屏，原本完全沒有文件提到它。
- 介面文案仍有一處舊工作台字樣：`workbench-settings-panel.tsx` 的「隐藏不删除项目，也不影响 Skills 或制作任务」中的「制作任务」屬於已移除的製作流程；它沒有測試綁定，留待製作人決定措辭。另一處待製作人決定：`story-overview.tsx` 與 `story-flow-preset.ts` 的界面標籤用繁體（「工作台總覽」「流程預設」），同一工作台的其餘界面用簡體（「显示的页卡」「小说」），兩種寫法同時出現在一個面板裡。

### 這輪加的防漂 verifier

- `scripts/tests/docs-facts.test.mjs`：讀 root `package.json` 的版本、`packages/dsh-plugin/package.json` 的 `engines.node`、`packages/knowledge/oh-story/manifest.json` 的 `bundleVersion` 與 skills／roles 計數，逐份檢查四個 README 是否講同一組事實，並拒絕任何低於 `engines.node` 的 Node 宣言。由 `pnpm test:scripts` 自動納入，不需要新增 script 條目。
- `scripts/tests/data-contract-type-ownership.test.mjs`：把 `docs/DATA-CONTRACT.md` 第四節點名的每個型別對照該條目自己寫明的 schema 檔；core 列出 core 沒有的型別、或把型別歸到沒有定義它的 module，都算失敗。它擋的是 2026-12-15 schema 分層之後文檔仍在寫「core 有 `Target`、`Character.*`、`Relation.*`、`Intimacy.*`、`Condition.*`、`Volume.*`、`Sim.*`」這類說法；同一輪 `docs/DATA-CONTRACT.md`、`docs/reference/repo-map.md`、`docs/reference/schema-contexts.md` 已按各 `*.module.schema.json` 的實際 `$defs` 逐檔改正（`Species` 在 world module、`Beat.Rejection`／`Chapter.Ref` 在 narrative module，`Domain.Document` 是 2026-12-17 已刪的死類型）。
- 兩條都是先 red 再 green：`docs-facts` 在未改 README 前點名三份 README 的 `Node.js 18+`；`data-contract-type-ownership` 在舊文件下直接失敗，把 `Species` 塞回 core 一條也会失敗，改完文件後 4 項全過。
- `scripts/tests/holder-ref-identity.test.mjs` 的 unused-var（HEAD 遺留，`eslint . --max-warnings=0` 因此紅，`pnpm verify` 與 CI quality gate 一併變紅）已刪除該死常數；該檔三項測試在刪前後都過。
- `target-registry-coverage.test.mjs` 在 HEAD 就是紅的：文件鏡像少了 `sequence` 這個 target kind、`world` 段落列了已不存在於 `KIND_SECTIONS` 的 `reveal`、`tracking-secret` 少了 `fact_id`／`notes`。以程式為準修文件後轉綠；`sequence` 在 `TARGET_KINDS` 但不在 `KIND_SECTIONS`，所以它只能整份文件提案（`section: null`），這是代碼現況，不是文件漏寫。

## Verification

- `pnpm assets:check`、`pnpm build`、`pnpm test:unit`、`pnpm verify` 通過。
- `pnpm test:dsh` 在 DSH `0.2.2-rc.5` 通過（單一 oh-story 工作台、17 Skills、local fixture provider）。
- 2026-12-19 收尾輪的證據：`pnpm verify` 全鏈通過（lint、typecheck、assets index、shared assets、dsh boundary、`pnpm test:scripts` 1,292 tests / 0 fail、`pnpm test:unit`、build、`pnpm test:ael`）。`pnpm --filter @oh-story/dsh test` 32 files／304 tests 全過，其中兩條新斷言在改源碼前為 red。`node --test scripts/tests/docs-facts.test.mjs` 5 項全過，`node --test scripts/tests/data-contract-type-ownership.test.mjs` 4 項全過，`node --test scripts/tests/target-registry-coverage.test.mjs` 2 項全過。`pnpm docs:kinds:check`、`pnpm docs:api:check`、`pnpm docs:adult:check`、`pnpm check:modules` 皆退出 0。
- `.ael/ael.lock` 的 delta 只有一條：`invariant.creative_paths_confined` 的 verifier `packages/dsh-plugin/tests/workspace-route.test.ts` 內容雜湊更新（該檔新增一條「媒體路由對非媒體路徑回 415 且不帶舊工作台字樣」的測試，測試本身是在守這條邊界，不是放寬它）。由 `ael lock` 重新 baseline，並用 `git -c ael.architect=true commit` 接受；除此之外 `.ael/` 未改。
