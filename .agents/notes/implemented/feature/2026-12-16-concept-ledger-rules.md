# Agent Note: 概念帳本只追加，生成必讀否決

Status: Implemented

## Problem

概念生成有兩條規則沒有落地。第一，AI 生成新提案時可能重提已被否決的點子，因為 `rejected_items` 只是靜靜躺在概念檔裡。第二，`accepted_items` 是作者的決定，但 AI 可以直接改寫或刪除 JSON 裡的條目，決定就消失。

## Decision

- 生成提案前必須讀 `rejected_items` 與它們的 `reason`；不得重提同一個壞點子，要提相近的必須說明與那條 reason 的差異。
- `accepted_items` 對 AI 是唯讀。只有作者可以編輯或撤回。
- AI 的唯一寫入路徑是 `concept.js append`。它只追加，不刪除、不改寫既有條目。
- 同一個 phase 最多存在於 `accepted_items`、`current_proposal`、`rejected_items` 三者之一。重複或跨清單搬移一律拒絕，訊息點名它現在在哪裡。
- phase 的身分是內容，不是 id：鍵排序後的正規化形式相等就算同一個 phase。

## Alternatives considered

- 在 `concept.schema.json` 加 `uniqueItems`：拒絕。唯一性是跨三個清單的事實，單一欄位內的 `uniqueItems` 表達不了。
- 讓 AI 把 accepted 搬到 rejected：拒絕。那是作者的撤回權。
- 只寫在 SKILL.md 當提示：拒絕。提示擋不住直接改檔，所以另有一個只追加的工具。

## Consequences

- 近似重複仍可能換句話出現；`reason` 的比對是提示規則，不是驗證器。
- `concept.js` 需要 `json-schema.js` 與 `fs-safe.js`，`shared/manifest.json` 因此把 `story-concept` 列為這兩個 asset 的 consumer。
- 作者若要撤回，直接編輯概念檔；工具不會替他做。

## Verification

`node --test scripts/tests/concept-ledger.test.mjs`：16 pass。另通過 `pnpm test:schemas`、`pnpm test:schema-consistency`、`pnpm assets:check:shared` 與 `ael check --strict --depth`。

來源：本次對話的概念帳本討論（2026-12-16）。
