# Agent Note: 架構圖改成由 `.ael` 產生並逐字比對，不再手繪

Status: Implemented

## Problem

`docs/ARCHITECTURE.md` 有兩張手繪 Mermaid（runtime flowchart 與兩條 sequence），描述的是「執行時怎么走」，對應的邊界權威卻是 `.ael/system.k` 裡的 component、`uses` 與 `forbids`。兩邊沒有任何綁定：`.ael` 加一條 `uses` 或改掉一個 `forbids`，文件不會紅，讀的人仍照舊圖理解邊界。同時 `docs/api/index.html`（JSON Schema 的 UML 類別圖，`scripts/build-api-diagrams.mjs` 產生）也出現同樣的問題——它有自己的 `--check`，但 `pnpm verify` 與 `scripts/tests/` 都沒跑它，所以 12-22 之後 schema 改了它也不會紅（`docs/DATA-CONTRACT.md` 第 180 行卻寫「`pnpm docs:api:check` 防漂移」，文件的說法比實際的門更強）。

第一性原則：文件裡凡是从另一份權威 derives 出来的圖，只有「產生 + 比對」兩種動作能保持正確；手繪的代價是把漂移變成沉默。

## Decision

1. `docs/ARCHITECTURE.md` 新增「Component map」一節，內容是 `ael inspect --mermaid` 的逐字輸出（AEL CLI 內建的 Mermaid 輸出，不是本 repo 寫的產生器）。圖只有 solid=declared `uses`、dashed red=`forbids`；owns glob、statement、invariant 一律不放進圖，改指 `ael map` 與 `ael contract <path>`，避免同一份事实兩個家。
2. 新增 `scripts/tests/ael-component-map-sync.test.mjs`：跑 `ael inspect --mermaid`，與文件中 `## Component map` 底下那個 mermaid 區塊逐字比對；另斷言文件寫出重產的指令。依 `scripts/tests/layout-contract-sync.test.mjs` 的既有形態（呼叫產生器自己的 check），不新发明机制。
3. 本輪沒有手繪改動：兩張手繪的 runtime/sequence 圖保留，因為它們描述的時序不在 `.ael` 裡（`ael` 只描述 component 邊界與 operation，不描述訊息序列）。新增的圖與它們各有職責，不互相取代。

被否決的替代方案：

- `hand_drawn_component_diagram`：照舊手繪一張元件圖。被否決：與 `.ael/system.k` 無綁定，正是本次要修的那類漂移。
- `standalone_mmd_file`：把圖另存成 `docs/architecture.mmd` 再由文件引用。被否決：同一事实兩個家，而且 Mermaid 在 Markdown 檔裡已能直接渲染，另存檔只增加一個要同步的物件。
- `write_our_own_generator_from_ael_map_json`：用 `ael map --json` 自己產生更豐富的圖（含 statement）。被否決（本輪）：CLI 已給出邊界圖，自己寫產生器要先有需求；真有需求時把它接在 `docs:check` 上，不需要新流程。

## Consequences

- `.ael/system.k` 的 component、`uses` 或 `forbids` 一旦改動，`scripts/tests/ael-component-map-sync.test.mjs` 就紅；要讓文件綠，必須先改規格再重產，順序被測試固定。
- 對 `ael` CLI 的依賴沒有增加：`pnpm test:ael` 已在 `pnpm verify` 裡要求該二元檔。
- 衍生產品的「產生 + 比對 + 接進 gate」是同一条规则，`docs/api/index.html` 那三個 `--check` 接進 `pnpm docs:check` 的工作在本輪同期進行，事实見本檔下一節（同一決定、同一天）。

## Verification

- 新增測試的 red-green：把 `docs/ARCHITECTURE.md` 圖中一條 `forbids` 的目標由 `product_harness` 改成 `knowledge_tooling`，`node --test scripts/tests/ael-component-map-sync.test.mjs` 報 `Component map is stale`（exit 1）；改回後 exit 0。計數口徑：一個斷言一次執行，非行數。
- `node --test scripts/tests/ael-component-map-sync.test.mjs scripts/tests/docs-diagrams.test.mjs scripts/tests/docs-facts.test.mjs scripts/tests/docs-path-references.test.mjs`：38 tests、38 pass、0 fail（含手繪圖的結構守衛對新區塊通過）。
- `ael check --strict --depth`：82 entities、0 errors、0 warnings。

來源：`docs/ARCHITECTURE.md`；`scripts/tests/ael-component-map-sync.test.mjs`（新增）；`scripts/tests/layout-contract-sync.test.mjs`（形態參考）；`docs/DATA-CONTRACT.md` 第 180 行的主張。
