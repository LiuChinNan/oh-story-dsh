# Agent Note: 完整鍵路徑詞彙表與四層 guide word

Status: Implemented

## Problem

創意 JSON 是整包 `key: value` 交給 AI writer 的寫作指引，沒有程式逐一指定讀取單一創意鍵。既有的 `field-glossary.json` 用 414 個裸鍵名做索引，既無法表達「同一字在不同 domain 各有標準義」，也讓 `annotate-oh-story-schemas.mjs` 從 glossary 的 8 個 `enum` 反覆把敘事提示鎖回封閉值。兩份 pending 稽核（`2026-12-19-required-field-classification.md`、`2026-12-19-closed-field-relaxation.md`）假設要逐欄位問「程式會不會分支」，層次錯誤，且始終未產出清單。

## Decision

`field-glossary.json` 升級為 `schemaVersion: 2`，是已審查 guide word 的唯一權威。每筆以完整 JSON 鍵路徑（`$id#/<json-pointer>`）為鍵，記 `layer`、`zh` 與選填 `examples`；條目依 AGENTS.md 六的四層優先序（身分 → 戲劇 → R-18 → CK3 形狀）排序。全樹 103 個唯一 `$id`、1635 條唯一完整屬性路徑全數收錄，計身分 456、戲劇 1075、R-18 29、CK3 形狀 75。原本 8 個 glossary `enum` 之中，6 組敘事詞彙改為 `examples`，`op` 與 `severity` 不進 glossary 的範例欄，封閉值域仍由協定 schema 自己宣告。

`annotate-oh-story-schemas.mjs` 改以完整路徑查表，只同步 `description`，不再注入 `enum`；`schema-consistency.test.mjs` 的 field glossary 測試改為完整路徑雙向比對與四層排序檢查；`audit-schema-naming.mjs` 的 synonyms 與 `build-api-diagrams.mjs` 的 `fieldNote` 同步改用完整路徑。schema 檔案不新增 `x-guide` 或任何自訂標記，也不改動書內 `.story/` 產物與摘要。

## Alternatives considered

- 逐鍵標 `x-guide`：等於把「整包交給 writer」拆成數千個人工標記，且在 schema 內造出第二個分類權威。
- 逐鍵問程式是否分支：前提是有人指定讀取創意鍵，與實際讀者只有 AI writer 不符；改為由完整路徑 glossary 單向記錄已審查 guide word，舉證責任留在少數協定／帳本契約上。
- 裸鍵名加 `paths` 陣列：保留四個消費者不改，但完整路徑仍不是主鍵，同名不同義無法各自持義。

## Consequences

- 同名不同義（如 `stance` 在政治與聲音）各有自己的完整路徑條目與 `zh`，不再互相覆蓋；synonyms 報告可直接指向具體路徑。
- 新增或改名 schema 屬性時，`annotate --check` 與 `schema-consistency` 會指出未審查的完整路徑，不再靠裸鍵名猜測。
- `.ael/system.k` 的 `decision.json_is_a_hint_hard_and_soft_layers`、`annotate-oh-story-schemas.mjs` 與 `audit-schema-naming.mjs` 描述已依製作人授權同步，並以 AEL architect 提交接受規格變更。
- 四層 `layer` 由明示的字彙規則機械分類，屬初審；逐路徑語義覆核由 `pnpm audit:naming` 的 report-only 報告交人裁定。

## Verification

- `node scripts/annotate-oh-story-schemas.mjs --check`：schemas 181，annotated 0，missing full paths 0，not Chinese 0，exit 0。
- `node --test scripts/tests/oh-story-schemas.test.mjs scripts/tests/schema-consistency.test.mjs`：16 tests 全綠，含完整路徑雙向與四層排序。
- `node scripts/build-api-diagrams.mjs --check`：api diagrams OK。
- `pnpm audit:naming`：report-only 執行完成，synonyms 以完整路徑呈現。
- `ael check --strict --depth`：89 entities，0 errors，0 warnings，361/361 symbols covered（L009 提交後）。

## Landing

途徑一（宣告式協定白名單）與容器級 `x-guide` 均已否決並由本筆記取代；本提案結案於 `2bc5cd39`（完整鍵路徑詞彙表與四個消費者）與 `17c99ce8`（AEL 規格同步）。兩份 pending 稽核筆記已移除，History 留於 git。

後續補上 L009（`scripts/schema-guide-rules.mjs` 與 `scripts/check-oh-story-schemas.mjs`），讓「下一個新鍵仍是 guide word」從審查紀錄變成強制形狀：以 glossary `layer` 對 diff 觸及的完整路徑擋住 `required`、`enum`／`const`／`pattern`／`min*`／`max*` 與封閉純 guide 物件，詞彙層級核對維持 report-only。`--report` 唯讀點出既有位點（口徑：唯一 `$id` 去重後，501 個 required、85 個 enum、226 個 minLength、12 個 const、6 個 pattern、121 個純 guide 物件未開 `additionalProperties: true`；含 skill 副本則共 2962 個位點、7 個詞彙層級提示），留作分批清債，不阻塞新鍵。

來源：`2bc5cd39`、`17c99ce8`、`b9db7f57`、`f51cd9a1`。
