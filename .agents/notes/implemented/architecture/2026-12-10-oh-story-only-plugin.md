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
- 介面語言與最後一句舊詞由製作人在 2026-12-19 裁定：作者可見的界面文案一律簡體，`workbench-settings-panel.tsx` 的「不影响 Skills 或制作任务」改為「不影响 Skills 或写作流程」。決定、範圍（哪些字串算界面文案、哪些雙拼別名是資料不能轉）與它的 verifier 記在 `.agents/notes/implemented/feature/2026-12-19-workbench-copy-simplified-only.md`。

### 這輪加的防漂 verifier

- `scripts/tests/docs-facts.test.mjs`：讀 root `package.json` 的版本、`packages/dsh-plugin/package.json` 的 `engines.node`、`packages/knowledge/oh-story/manifest.json` 的 `bundleVersion` 與 skills／roles 計數，逐份檢查四個 README 是否講同一組事實，並拒絕任何低於 `engines.node` 的 Node 宣言。由 `pnpm test:scripts` 自動納入，不需要新增 script 條目。
- `scripts/tests/data-contract-type-ownership.test.mjs`：把 `docs/DATA-CONTRACT.md` 第四節點名的每個型別對照該條目自己寫明的 schema 檔；core 列出 core 沒有的型別、或把型別歸到沒有定義它的 module，都算失敗。它擋的是 2026-12-15 schema 分層之後文檔仍在寫「core 有 `Target`、`Character.*`、`Relation.*`、`Intimacy.*`、`Condition.*`、`Volume.*`、`Sim.*`」這類說法；同一輪 `docs/DATA-CONTRACT.md`、`docs/reference/repo-map.md`、`docs/reference/schema-contexts.md` 已按各 `*.module.schema.json` 的實際 `$defs` 逐檔改正（`Species` 在 world module、`Beat.Rejection`／`Chapter.Ref` 在 narrative module，`Domain.Document` 是 2026-12-17 已刪的死類型）。
- 兩條都是先 red 再 green：`docs-facts` 在未改 README 前點名三份 README 的 `Node.js 18+`；`data-contract-type-ownership` 在舊文件下直接失敗，把 `Species` 塞回 core 一條也会失敗，改完文件後 4 項全過。
- `scripts/tests/docs-path-references.test.mjs`：解析當前文件（README 三份、插件 README、DESIGN、CONTRIBUTING、SECURITY、AGENTS、`docs/**`）點名的檔案路徑與 `.agents/notes/**` 連結，按讀者會嘗試的根（repo、知識集根、各 skill 目錄）解析，全部找不到就失敗。它抓到的實例：`docs/DATA-CONTRACT.md` 指向 `.agents/notes/proposed/architecture/2026-12-13-r18-japanese-novel-template.md`，而那份筆記早已移到 `implemented/`；已改正。`docs/VALIDATION.md` 的檔案路徑是當時的發版證據（含相鄰 checkout 裡的上游檔），不適用這個檢查，所以只對它檢查筆記連結。
- `scripts/tests/docs-diagrams.test.mjs`：`docs/ARCHITECTURE.md` 的執行期元件圖與兩條時序圖、`docs/reference/schema-contexts.md` 的 context 圖，都要結構完整（subgraph／alt／loop 與 `end` 平衡、括號平衡、沒有空標籤或無目標箭頭），圖裡點名的貢獻（`oh_story_role`、`oh_story_bundled_reference`、`/api/oh-story/*`、`replaceIfVersion`、`tools/pre-execute`）不得消失，context 圖的節點與 module 成員必須逐字等於 `scripts/schema-modules.json`。red-green：對 HEAD 版 `docs/ARCHITECTURE.md` 跑該檔為 5 pass／1 fail，補上圖後 6 項全過。
- `.agents/notes/proposed/architecture/2026-12-16-schema-context-map.md` 加了 2026-12-19 的覆核段：module 是十一個不是九或十個，`core` 只剩不分域型別，尚未實作的 BookTime 與共用 Delta 仍是 proposed。
- `scripts/tests/holder-ref-identity.test.mjs` 的 unused-var（HEAD 遺留，`eslint . --max-warnings=0` 因此紅，`pnpm verify` 與 CI quality gate 一併變紅）已刪除該死常數；該檔三項測試在刪前後都過。
- `target-registry-coverage.test.mjs` 在 HEAD 就是紅的：文件鏡像少了 `sequence` 這個 target kind、`world` 段落列了已不存在於 `KIND_SECTIONS` 的 `reveal`、`tracking-secret` 少了 `fact_id`／`notes`。以程式為準修文件後轉綠；`sequence` 在 `TARGET_KINDS` 但不在 `KIND_SECTIONS`，所以它只能整份文件提案（`section: null`），這是代碼現況，不是文件漏寫。
- 同一條鏡像測試再加第三條斷言：`targets.js` 標成 `apply: "external"` 或 `tracking: true` 的 kind，必須全部出現在文件的「不支援物化」那一行。它點名的漏寫就是 `sequence`（場景落差是審查發現，accept 只記決定、不寫檔，見 `targets.js` 的註解與 `proposal-accept.js` 的 `external: true` 分支）；文件補上後通過，把 `sequence` 拿掉就又紅。
- `scripts/tests/target-registry-paths.test.mjs` 是同一面鏡子的下半部：文件第七節把每個 kind 的輸出路徑寫成字面模式（`settings/characters/{id}.json`、`outline/volume-{NN}.json`），權威其實是 `targets.js` 每個 kind 的 `document()`／`path()`。該測試用 `resolveBookLayout()` 對一個暫定書根構造真實相對路徑（16 個 `apply` 解析為 `file` 的 kind；`tracking: true` 16 個、`apply: "external"` 6 個不在內，合計 38），再要求該節以目錄＋檔名模式覆蓋它（`{id}` 是一段路徑、`{NN}`／`{NNN}` 是數字）。它同时核对「文件形狀」條目：`{ schema_version, kind, id, sections }` 四欄都要在，且不得聲稱 `body`。red 抓到三條實際漏寫與一個虛構欄位：`.story/config.json`（`book.config`）、`outline/volume-03.md`（`plot-event` 走 `path()`）、`chapters/第003章.md`（`chapter`）沒有被該節覆蓋，而 `body` 在任何寫檔程式與 `document.schema.json` 都不存在（`materialize` 對整份候選直接報「提案必須指定段落，不能只改正文」）。文件以程式為準修正後轉綠，`target-registry-coverage.test.mjs` 三項仍綠。

## Verification

- `pnpm assets:check`、`pnpm build`、`pnpm test:unit`、`pnpm verify` 通過。
- `pnpm test:dsh` 在 DSH `0.2.2-rc.5` 通過（單一 oh-story 工作台、17 Skills、local fixture provider）。
- 2026-12-19 收尾輪的證據：`pnpm verify` 全鏈通過（lint、typecheck、assets index、shared assets、dsh boundary、`pnpm test:scripts` 1,292 tests / 0 fail、`pnpm test:unit`、build、`pnpm test:ael`）。`pnpm --filter @oh-story/dsh test` 32 files／304 tests 全過，其中兩條新斷言在改源碼前為 red。`node --test scripts/tests/docs-facts.test.mjs` 5 項全過，`node --test scripts/tests/data-contract-type-ownership.test.mjs` 4 項全過，`node --test scripts/tests/target-registry-coverage.test.mjs` 2 項全過。`pnpm docs:kinds:check`、`pnpm docs:api:check`、`pnpm docs:adult:check`、`pnpm check:modules` 皆退出 0。
- `.ael/ael.lock` 的 delta 只有一條：`invariant.creative_paths_confined` 的 verifier `packages/dsh-plugin/tests/workspace-route.test.ts` 內容雜湊更新（該檔新增一條「媒體路由對非媒體路徑回 415 且不帶舊工作台字樣」的測試，測試本身是在守這條邊界，不是放寬它）。由 `ael lock` 重新 baseline，並用 `git -c ael.architect=true commit` 接受；除此之外 `.ael/` 未改。
