# Agent Note: 架構圖改成由 `.ael` 產生並逐字比對，不再手繪

Status: Implemented

## Problem

`docs/ARCHITECTURE.md` 有兩張手繪 Mermaid（runtime flowchart 與兩條 sequence），描述的是「執行時怎么走」，對應的邊界權威卻是 `.ael/system.k` 裡的 component、`uses` 與 `forbids`。兩邊沒有任何綁定：`.ael` 加一條 `uses` 或改掉一個 `forbids`，文件不會紅，讀的人仍照舊圖理解邊界。同時 `docs/api/index.html`（JSON Schema 的 UML 類別圖，`scripts/build-api-diagrams.mjs` 產生）也出現同樣的問題——它有自己的 `--check`，但 `pnpm verify` 與 `scripts/tests/` 都沒跑它，所以 12-22 之後 schema 改了它也不會紅（`docs/DATA-CONTRACT.md` 第 180 行卻寫「`pnpm docs:api:check` 防漂移」，文件的說法比實際的門更強）。

第一性原則：文件裡凡是从另一份權威 derives 出来的圖，只有「產生 + 比對」兩種動作能保持正確；手繪的代價是把漂移變成沉默。

## Decision

1. `docs/ARCHITECTURE.md` 新增「Component map」一節，內容是 `ael inspect --mermaid` 的逐字輸出（AEL CLI 內建的 Mermaid 輸出，不是本 repo 寫的產生器）。圖只有 solid=declared `uses`、dashed red=`forbids`；owns glob、statement、invariant 一律不放進圖，改指 `ael map` 與 `ael contract <path>`，避免同一份事實有兩個家。
2. 新增 `scripts/tests/ael-component-map-sync.test.mjs`：跑 `ael inspect --mermaid`，與文件中 `## Component map` 底下那個 mermaid 區塊逐字比對；另斷言文件寫出重產的指令。依 `scripts/tests/layout-contract-sync.test.mjs` 的既有形態（呼叫產生器自己的 check），不新发明机制。
3. 本輪沒有手繪改動：兩張手繪的 runtime/sequence 圖保留，因為它們描述的時序不在 `.ael` 裡（`ael` 只描述 component 邊界與 operation，不描述訊息序列）。新增的圖與它們各有職責，不互相取代。
4. `package.json` 新增聚合點 `docs:check`（`docs:api:check`、`docs:kinds:check`、`docs:adult:check`、`layout:contract:check`），並插進 `verify` 的 `dsh:boundary` 之後、`test:scripts` 之前：先跑便宜的產生文件檢查，再跑測試。既有指令不改名、不重排，因為 `docs/DATA-CONTRACT.md` 與 CI 都按名字引用它們。
5. 新增 `scripts/tests/docs-generated-freshness.test.mjs`（4 條）：清單由掃描 derives——同時 (i) 宣告 `--check`、(ii) 會 `writeFileSync`、(iii) 它寫的 `docs/…` 是 tracked 檔，三者成立才算文件產生器，所以未來新增產生器會自己被要求接上。斷言 `docs:check` 涵蓋每個產生器、`verify` 含 `docs:check`、每個列出的 `--check` 都 exit 0，並自我保護地要求 derives 至少抓到已知產生器（避免掃描壞掉讓聚合無條件通過）。實測 derives 恰好得到 `build-api-diagrams.mjs`、`build-kind-inventory.mjs`、`build-adult-template-doc.mjs`；正確排除的有 `annotate-oh-story-schemas.mjs`（改的是 schema 來源）、`apply-story-io-contract.mjs`（寫 SKILL.md，且它的 `--check` 本來就 exit 1）、`sync-shared-assets.mjs`（產出是 git-ignored 副本，已由 `assets:check:shared` 守）。`sync-layout-contract.mjs` 寫的是 `packages/dsh-plugin/src/` 下的產生檔，不在 `docs/`，derives 抓不到，依既有形態以 `MANUAL_GENERATORS` 明確列入並註明它同時已被 `layout-contract-sync.test.mjs` 守（同一類產生檔由同一個聚合點守，雙重守護無害）。
6. `CONTRIBUTING.md` 的「本地驗證」補「生成文件」一節：四份進版控的產生文件、各自的來源與產生指令、`:check` 的命名形式，並寫明 `docs/ARCHITECTURE.md` 的 Component map 不屬於 `docs:check` 而由 `ael-component-map-sync` 逐字比對；`verify` 那行的說明加上「生成文件新鮮度」。
7. `docs/api/index.html` 重新產生。真實落差（計數口徑：HTML 內 `class X {` 宣告數與 `scripts/schema-modules.json` 的 ownership 條目數）：類別 72 → 73，新增的只有一個 `Narration`（`viewpoint_id`、`person`、`tense`、`reliability`、`tenor`）；`$defs` 歸屬 157 → 164（character +1、social +1、narrative +3、intimacy +1、kernel +1），圖組數與 contexts 數不變。這是 `53145ecc` 等 schema／profile 改動落地後從未重跑 `docs:api` 留下的落後，也正是「沒有門所以沒人發現」的具體後果。

被否決的替代方案：

- `hand_drawn_component_diagram`：照舊手繪一張元件圖。被否決：與 `.ael/system.k` 無綁定，正是本次要修的那類漂移。
- `standalone_mmd_file`：把圖另存成 `docs/architecture.mmd` 再由文件引用。被否決：同一個事實只有一個家，而且 Mermaid 在 Markdown 檔裡已能直接渲染，另存檔只增加一個要同步的物件。
- `write_our_own_generator_from_ael_map_json`：用 `ael map --json` 自己產生更豐富的圖（含 statement）。被否決（本輪）：CLI 已給出邊界圖，自己寫產生器要先有需求；真有需求時把它接在 `docs:check` 上，不需要新流程。

## Consequences

- `.ael/system.k` 的 component、`uses` 或 `forbids` 一旦改動，`scripts/tests/ael-component-map-sync.test.mjs` 就紅；要讓文件綠，必須先改規格再重產，順序被測試固定。
- 對 `ael` CLI 的依賴沒有增加：`pnpm test:ael` 已在 `pnpm verify` 裡要求該二元檔。
- 衍生產品的「產生 + 比對 + 接進 gate」是同一條規則，`docs/api/index.html` 那三個 `--check` 接進 `pnpm docs:check` 的工作在本輪同期完成，事實見本檔 Decision 第 4–7 點。

## Verification

- 新增測試的 red-green：把 `docs/ARCHITECTURE.md` 圖中一條 `forbids` 的目標由 `product_harness` 改成 `knowledge_tooling`，`node --test scripts/tests/ael-component-map-sync.test.mjs` 報 `Component map is stale`（exit 1）；改回後 exit 0。計數口徑：一個斷言一次執行，非行數。
- `node --test scripts/tests/ael-component-map-sync.test.mjs scripts/tests/docs-diagrams.test.mjs scripts/tests/docs-facts.test.mjs scripts/tests/docs-path-references.test.mjs`：38 tests、38 pass、0 fail（含手繪圖的結構守衛對新區塊通過）。
- `ael check --strict --depth`：82 entities、0 errors、0 warnings。
- 產生文件門的 red-green（另一輪同步完成，逐條由參與者自己跑過）：把 `docs/api/index.html` 還原成 `git show HEAD:docs/api/index.html` 後 `node scripts/build-api-diagrams.mjs --check` 紅、`docs-generated-freshness.test.mjs` 的第 3 條紅；從 `docs:check` 抽掉 `docs:api:check` 第 2 條紅；從 `verify` 抽掉 `pnpm docs:check` 第 3 條紅；還原後全部綠。
- `pnpm docs:check`：四項 exit 0（`api diagrams OK`、`kind inventory OK (93 kinds)`、`adult template doc OK`、`layout contract in sync`）。
- `node --test scripts/tests/docs-generated-freshness.test.mjs`：4 tests、4 pass、0 fail。
- 重產後的落差計數（口徑見 Decision 第 7 點）：類別 72 → 73、`$defs` 歸屬 157 → 164、HTML 行數 2518 → 2551（`+47/−7`）。

來源：`docs/ARCHITECTURE.md`；`scripts/tests/ael-component-map-sync.test.mjs`（新增）；`scripts/tests/docs-generated-freshness.test.mjs`（新增）；`package.json`（`docs:check` 與 `verify`）；`CONTRIBUTING.md`；`docs/api/index.html`（重產）；`scripts/tests/layout-contract-sync.test.mjs`（形態參考）；`docs/DATA-CONTRACT.md` 第 180 行的主張。
