# Agent Note: 路徑詞彙以 layout.js 為單一權威

Status: Implemented

## Problem

DSH 工作台（`packages/dsh-plugin/src/creative-paths.ts`）手抄了一份 Oh Story 的書目錄與檔名詞彙，正本在 `packages/knowledge/oh-story/shared/scripts/layout.js`。兩份沒有共同來源，實際已經漂移：插件缺 `對標`、`拆文庫`、`題材與大綱.md`／`题材与大纲.md`，也沒有短篇根檔 `characters.md`／`人物表.md`。結果是合法的 Oh Story 路徑在工作台不被認得（檔案樹、creative root 判定、短篇書判定）。

## Decision

`layout.js` 是磁碟詞彙的唯一權威，插件是鏡像。新增 `scripts/tests/story-path-vocabulary.test.mjs` 作為跨 component 契約測試：它用 `createRequire` 讀 `layout.js`，用 Node 24+ 的原生 type stripping 直接 import 插件的 `.ts`，逐一斷言每個目錄／檔名拼法在插件端仍屬同一家族。任何一邊新增拼法而另一邊沒跟上，測試就紅。插件本身的 `SHORT_FILE_METADATA` 與 DSH 整合提示同步補上 `characters` 家族，讓「提示只列手抄子集」的既有測試維持綠燈。

## Alternatives considered

- 執行時 import `layout.js`：插件與 skills 是分開部署的（插件在 DSH host process，skills 在作者工作區），CJS 對 TS 的邊界也不乾淨；會把兩個 component 的部署綁在一起。否決。
- 抽出一份共用 JSON 詞彙，由 `layout.js` 與插件各自讀取：長期最乾淨，但要動 `shared/manifest.json` 與每個 skill 的副本，並改 ael 的 component 邊界宣告。目前只有兩個消費者，先留下契約測試；出現第三個消費者時再做。
- 不做：漂移已經發生，且會靜默地讓合法路徑失效。否決。

## Consequences

- 新增一個 layout 拼法時，必須同時更新插件詞彙、工作台目錄標籤與 DSH 整合提示；契約測試會指出漏掉的那一個。
- 契約測試依賴 Node 24+ 直接 import TypeScript；本 repo 的 `engines.node` 已是 `>=24.0.0`，且它由既有的 `pnpm test:scripts`（`node --test scripts/tests/`）自動納入，不需要新的 npm script。
- 兩個 component 的邊界不變：測試屬免責的 test 檔案，不動 ael ownership。

## Verification

- `node --test scripts/tests/story-path-vocabulary.test.mjs` → 6 pass, 0 fail
- 紅綠證據：暫時從 `creative-paths.ts` 移除 `對標` → 1 fail（`every book and workspace directory spelling keeps its family`，actual `undefined`）；還原 → 6 pass
- `pnpm --filter @oh-story/dsh test` → 32 files, 304 tests pass
- `pnpm typecheck` → exit 0；`pnpm lint` → exit 0
- `ael check` → 78 entities, 0 errors, 0 warnings
