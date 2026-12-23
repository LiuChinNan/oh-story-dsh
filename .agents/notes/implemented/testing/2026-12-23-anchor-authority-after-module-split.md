# Agent Note: 模組拆分後，規格錨點與文件守衛要重新綁到真正的來源檔

Status: Implemented

## Problem

`ba4d074d` 把 `packages/knowledge/oh-story/shared/scripts/layout.js` 依職責拆成 `layout-shape.js`（名字與樣板）、`layout-resolver.js`（把名字解析成路徑與設定）與 `layout.js`（組合根，只再匯出並跑除錯 CLI）。拆分本身是對的，但它沒有帶著綁定一起走，結果 HEAD 上有三處同時失效，而且都是「文件與規格說的地方已經沒有那段程式碼」這一類：

1. `ael check --strict --depth` 報 3 個錯誤：`operation.shared_craft_scripts::resolve_book_layout` 的符號錨點仍指向 `layout.js#resolveBookLayout`，而該宣告已經在 `layout-resolver.js`；`scripts/md-table-query.mjs` 與 `scripts/sync-layout-contract.mjs` 沒有任何 component 的 `owns` 涵蓋（`bind/unowned-file`）。
2. `scripts/tests/docs-facts.test.mjs` 的兩個文件守衛變紅，但原因不是文件寫錯：它們從 `packages/dsh-plugin/src/creative-paths.ts` 以正規式抓 `SHORT_STORY_FILE_FAMILIES = { ... } as const`，而那份宣告早已由 `scripts/sync-layout-contract.mjs` 產生到 `creative-paths.contract.generated.ts`，`creative-paths.ts` 只剩 `import` 與再匯出。守衛因此斷言在一份匯入清單上，`assert.ok(families)` 直接拿到 `undefined`。同一檔案的另一個守衛（repo-map.md 的 shared 腳本數）也是紅的：它比對 `shared/manifest.json` 的實際數量（50），而 `docs/reference/repo-map.md` 還寫 48。
3. `docs/ARCHITECTURE.md` 與 `DESIGN.md` 對短篇根檔的拼寫其實是完整的，被修的是讀來源的方式，不是文件內容。對抗性審查時要先確認哪一邊是權威，否則會把一份正確的文件改錯。

## Decision

把綁定重新指向「宣告實際存在的那個檔案」，並且把新增的兩個來源檔歸給既有 component：

1. `.ael/system.k`：`resolve_book_layout` 的錨點改列兩個符號——`packages/knowledge/oh-story/shared/scripts/layout-resolver.js#resolveBookLayout`（把名字解析成路徑）與 `packages/knowledge/oh-story/shared/scripts/layout-shape.js#specFileNames`（該 operation 的 statement 本來就包含「canonical spec file names」，名字的來源在這裡）。組合根 `layout.js` 不再是錨點，因為它只再匯出。
2. `.ael/system.k`：`scripts/md-table-query.mjs` 與 `scripts/sync-layout-contract.mjs` 歸入 `knowledge_tooling` 的 `owns`，逐檔附一句話理由，與該 component 現有的 21 條 `impl.glob` 同一形式。
3. `docs/reference/repo-map.md`：執行層的 shared 腳本數改為 50（計數口徑：`shared/manifest.json` 的 `assets` 中 `file` 以 `scripts/` 開頭的條目數，與該檔自身宣稱的「逐份登記」同口徑），並把 `layout.js` 條目寫成組合根、點名兩個被匯出的模組，讓讀文件的人不會只找一個檔案。
4. `scripts/tests/docs-facts.test.mjs`：兩個短篇根檔守衛改讀 `packages/dsh-plugin/src/creative-paths.contract.generated.ts`（由 `layout:contract:check` 保證它與 `shared/scripts/layout.js` 的 `WORKBENCH_CONTRACT` 一致），並把兩段重複的抽出動作收斂成一個 `shortStoryFamilyBlock()`，避免以後兩邊讀到不同來源。
5. 新增 `scripts/tests/layout-module-surface.test.mjs`（4 個測試）：組合根必須再匯出 `layout-shape.js` 與 `layout-resolver.js` 的全部公開名稱、必須能取到 `WORKBENCH_CONTRACT`（`sync-layout-contract.mjs` 讀的就是它），且 `shared/manifest.json` 必須同時登記三個檔案並給相同的 consumers。red-green 證據：新增斷言前先確認 HEAD 上 `ael check` 與 `docs-facts` 已紅，修完才轉綠；`layout-module-surface.test.mjs` 的第三條斷言在只登記 `layout.js` 的情境下會紅（組合根沒有相應的 parts 就無法載入）。

被否決的替代方案：

- `single_anchor_on_the_composition_root`：把錨點留在 `layout.js`（它确实再匯出該符號）。被否決是因為 AEL 的 anchor 要能「matches no declaration」地驗證宣告存在，指向再匯出等於把錨點綁在代理上，下次改動匯出清單就不會紅。
- `own_the_sync_script_under_shared_craft_scripts`：`sync-layout-contract.mjs` 讀的是 `shared/scripts/layout.js`，`ael reconcile` 也回報兩者共有 3 個識別符、Jaccard 0.429（無直接 import）。仍選 `knowledge_tooling`：`shared_craft_scripts` 的領土是一條路徑 glob（`packages/knowledge/oh-story/shared/**`），放進來需要 catch-all glob；而該腳本的職責是「產生並檢查衍生文件／產生插件契約模組」，與 `knowledge_tooling` 的 statement 逐字對上。跨邊界的 co-change 是「消費者讀權威」的正常形狀，與其它產生器讀 knowledge 相同。
- `relax_the_doc_guard`：把兩個紅掉的守衛改成寬鬆比對。被否決：文件沒有錯，錯的是守衛读的來源；放寬會把「來源搬家」變成永久沉默。

## Consequences

- `.ael/ael.lock` 由 `ael lock` 重寫，delta 三條，逐條對應上述第 1 點：新增 `layout-resolver::resolveBookLayout`、新增 `layout-shape::specFileNames`、移除 `layout::resolveBookLayout`。`ael reconcile` 0 divergence、0 absence、無 cycle。
- 文件守衛从此跟随產生器：`creative-paths.ts` 之後再怎么改匯出，都不會讓文件守衛誤紅或誤綠。
- 新的組合根表面积測試把「拆分但只登記一部分」這類錯誤變成 red；它不重複 `ael check` 對錨點的驗證，避免兩道相同門。
- 暴露出的流程缺口：一次模組拆分至少同時碰到 `.ael/` 錨點、`shared/manifest.json`、`docs/reference/repo-map.md` 的計數、以及讀原始碼的文件守衛。這些目前靠人工記得，下一次拆分仍可能漏；把它們做成一條可跑的清單屬另一件事（見 `2026-12-23-generated-doc-freshness-gate`）。

## Verification

- `ael check --strict --depth`：由 `82 entities | 3 errors` 轉為 `0 errors`，只剩 `model/readonly-spec` 兩條（`.ael/system.k`、`.ael/ael.lock` 相對 HEAD 被修改），以 `git -c ael.architect=true commit` 接受；未自行使用 `ael check --yes`。
- `ael reconcile`：Divergences 0、Absences 0，component 表無 cycle。
- `node --test scripts/tests/docs-facts.test.mjs`：exit 0（修復前 2 fail）。
- `node --test scripts/tests/layout-module-surface.test.mjs`：4 tests、4 pass、0 fail。
- `node scripts/sync-layout-contract.mjs --check`、`node scripts/build-kind-inventory.mjs --check`、`node scripts/build-adult-template-doc.mjs --check`：皆 exit 0。

來源：`ba4d074d`、`c3fe8507`、`0eade97c`；`.ael/system.k`、`.ael/ael.lock`；`packages/knowledge/oh-story/shared/scripts/layout.js`、`layout-shape.js`、`layout-resolver.js`；`scripts/tests/docs-facts.test.mjs`、`scripts/tests/layout-module-surface.test.mjs`（新增）；`docs/reference/repo-map.md`。
