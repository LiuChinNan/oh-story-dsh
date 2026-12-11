# Agent Note: story-sim catalog 共用單一 schema

Status: Implemented

## Problem

`story-sim.js` 的 `validateCatalog` 原本把每個 catalog 檔的信封檢查（`schemaVersion === 1`、`kind === EXPECTED_KIND[key]`）寫成手寫條件，item 的欄位形狀只靠各 `validateXxx` 逐欄位檢查；`traits`、`skills`、`events`、`decisions`、`desires`、`intimacy`、`calendar`、`clubs` 八個檔的結構知識散在程式、文件與 `person-state.schema.json` 之間，新增欄位或打錯欄名只能靠語意檢查碰運氣，`clubs` 甚至完全沒有 item 檢查。`EXPECTED_KIND` 與 `CATALOG_FILES` 也是同一份對應表的兩份拷貝。

## Decision

- 新增 `references/data/story-sim/catalog.schema.json`，是 catalog 信封與 item 形狀的唯一正本：`$defs.envelope` 定義 `schemaVersion`（const 1）、`kind`（八值 enum）與可選 `note`；每個 kind 一個 doc 定義（`allOf` 參照信封，只宣告自己的陣列屬性與 item 欄位）；item 物件一律 `additionalProperties: false`，只列出該 kind 真正使用的欄位。
- `story-sim.js` 內建一個只支援該 schema 用到的關鍵字（`$ref`、`allOf`、`oneOf`、`type`、`const`、`enum`、`required`、`properties`、`additionalProperties`、`items`、`minItems`、`minLength`、`pattern`、`minimum`、`maximum`）的 JSON Schema 檢查器 `checkSchema`，`loadCatalog` 讀入 schema，`validateCatalog` 對每個 catalog 檔跑一次；`EXPECTED_KIND` 刪除，kind 對應只留在 schema。
- `oneOf` 沒有任何分支成立時，用文件自己的 `kind` 找對應分支並附上該分支的錯誤，避免只回一句「不符合」。
- 語意檢查（交叉引用、對稱性、範圍、adult-only）維持不變；schema 只負責信封與 item 形狀。

## Alternatives considered

- 只寫測試斷言每個檔符合 schema，不在執行期檢查：少一段程式，但 `story-sim validate` 與 `check-state` 執行時就看不到形狀錯誤。
- 每個 kind 的 doc 定義重複貼上信封欄位以換取 `additionalProperties: false`：違背「共用信封」，八份重複遲早漂移。
- 引入 ajv 等外部驗證器：本 repo 沒有這個依賴，且 schema 只用到固定子集，自己實作可控制錯誤訊息為中文。

## Consequences

- 新增 catalog kind 或 item 欄位時要同時改 schema 與（必要時）語意檢查；schema 沒登記的欄位會被 `story-sim validate` 判為多餘欄位。
- `--data` 指向自訂目錄時，該目錄必須包含 `catalog.schema.json`。
- `checkSchema` 不是通用 JSON Schema 實作；schema 若新增這個子集以外的關鍵字，檢查器會默默忽略它。

## Verification

- `node packages/knowledge/oh-story/skills/story-long-write/scripts/story-sim.js validate`：0 error、0 warning。
- `pnpm test:story-sim`：31 項通過（含 schema 覆蓋八個 kind、每個 catalog 檔符合 schema、錯誤 kind／schemaVersion、未知欄位、缺必填欄位、缺 `adultOnly` 被拒）。
- `pnpm verify`：通過。
