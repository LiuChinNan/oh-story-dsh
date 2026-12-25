# Agent Note: guide word 的 domain／persona／寫實約束機器化

Status: implemented

## Problem

122 個 kind、11 個 module 與 1,854 個完整鍵路徑 guide word 各自回答不同問題：`schema-modules.json` 管 module 歸屬，`persona-map.md` 管 15 個工業部門主責，`field-glossary.json` 管四層詞彙，但它們沒有連成一條鏈。對抗性審查找到三處可證實缺陷：`persona-map.md` 自稱覆蓋全部 module 卻漏 18 個 `$defs`（整個 religion/faith 家族、`Character.HistoryEntry`、`Species`、`Intimacy.Layers`、`Title.Domain`／`Register`／`Document`）；`schema-contexts.md` 把 module 說成所有 `$defs` 的唯一歸屬，但 glossary 引用了 95 個 kind 層 `$defs`；部分 `zh` 描述仍要求角色層或場景層檢查年齡，與書級 `adult_only` 唯一門檻衝突。

## Decision

`field-glossary.json` 升 `schemaVersion: 3`，每筆新增 `domain`（七個 context 加 `protocol`）、`persona`（`persona-map.md` 的十五個職稱，`identity` 與協定信封為 `null`）、`realism`（九種現實約束）；九種約束的 `what`／`why` 只放頂層 `realism_taxonomy`，不逐鍵複製散文，避免制造第二個人手維護權威。

`scripts/guide-word-atlas.mjs` 是唯一推導與檢查點：由 `schema-modules.json` 的 module→context、`persona-map.md` 的物件→部門→職稱、`layer` 與檔內明列的 `KIND_CONTEXT`／`KIND_PERSONA`／`KIND_REALISM`／`DEF_REALISM` 決定每鍵三值。`--check` 逐鍵比對，`--write` 重算；`scripts/tests/guide-word-atlas.test.mjs` 同時擋住漏映射與手改漂移。`persona-map.md` 補齊 18 個遺漏 `$defs` 後，`scripts/schema-modules.json` 的 190 個 owned `$defs` 全數有唯一主責。

## Alternatives considered

- 逐鍵手寫 1,854 × 3 個註解：否決。三份權威一改就漂移，而且等於把 `persona-map.md` 複製成第二份。
- 只新增 `docs/reference/guide-word-atlas.md`：否決。文件無法被 build-kit 與 L009 消費，不符合「機器化」。
- 保留 `schemaVersion: 2` 並把三值放選填：否決。本 repo 不留向後相容，12 份 `key-tree.js` 副本、標註器與兩支測試一次收斂到 v3。

## Consequences

`Character.State.sexual` 與 `world.legality` 的過期年齡描述已修，並同步共用資產副本。`Character.Identity.age`、`Character.State.age` 與 `Conditions.age_min` 的舊描述仍有「角色層／模板層年齡判斷」字樣：這三處各自是 `Character.State.required` 與 `Conditions` 的既有 L009 債（`age` required、`age_min` minimum/maximum、`Conditions.additionalProperties: false`），動它們會把整份 `required` 拉進 diff-scope 並暴露 8 個 soft key 的 required 債，因此留作下一刀「soft／hard 分類清算」，不在本刀混入執行期協定改動。

domain／persona／realism 是**編譯後的投影**，不是新的驗證閘門：寫作時仍以整包 guide word 交給 AI writer，L009 仍只管 `layer`，避免把寫實約束變成硬性欄位檢查。

## Verification

- `node scripts/guide-word-atlas.mjs --check`：OK（1,854 筆零漂移）。
- `node --test scripts/tests/guide-word-atlas.test.mjs scripts/tests/build-kit.test.mjs scripts/tests/schema-consistency.test.mjs scripts/tests/oh-story-schemas.test.mjs`：31 pass / 0 fail。
- `node scripts/annotate-oh-story-schemas.mjs --check`：234 schemas、0 missing、0 not Chinese。
- `pnpm check:modules`、`pnpm docs:kinds:check`、`pnpm assets:check:shared`：全數通過。

來源：`2026-12-24-full-path-glossary-guide-words.md`、`2026-12-25-build-kit-persona-departments.md`、`2026-12-25-title-x-tag-speech-gate.md`，以及 2026-12-25 製作人「機器化」裁定。
