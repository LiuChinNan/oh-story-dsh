# Agent Note: 身體靜態形貌 guide 詞（breast_detail／vulva_detail）

Status: Implemented

## Problem

角色卡是整包 `key: value` 交給 AI writer 的寫作指引，沒有一支程式逐鍵讀取創意欄位。乳頭、乳暈、陰唇、陰蒂這些 R-18 常態形貌過去只散在 `body.summary`、`body.build` 與正文裡，沒有獨立 guide 詞，writer 拿不到「要寫哪一面」的提示；同時 `Character.Body` 也沒有地方收這些不隨時間、衣物、姿勢或興奮改變的常量。

## Decision

`Character.Body` 增設兩個選填的扁平物件（不包 `sub_attrs` 外層）：

- `breast_detail`：`size`、`shape`、`nipple`、`areola`。
- `vulva_detail`：`contour`、`pubic_hair`、`labia_majora`、`labia_minora`、`clitoris`、`perineum`、`anus`。

兩段只寫常態形貌；會因時間、衣物、姿勢或興奮改變的內容歸 `Character.Sexual`（`cues`、`sensitivity`）、`Character.Outfit` 與場面正文。兩個新 `$defs`（`Character.BreastDetail`、`Character.VulvaDetail`）與 `Character.Body` 都聲明 `additionalProperties: true`：L009 要求純 guide 物件不得以封閉鍵關門，而往 Body 加鍵會讓 Body 進入 diff scope，舊債轉成新 finding，所以 Body 的 `additionalProperties` 由 `false` 翻成 `true`。

`field-glossary.json` 補 13 條 r18 條目（兩個 Body 屬性與十一鍵）；`scripts/schema-modules.json` 的 character ownership 登記兩個新 `$defs`；shared `persona-map.md` 的 casting 部門 objects 加兩個名字；`docs/api/index.html` 重生成（context 圖的 character `$defs` 計數 36→38）。

## Alternatives considered

- 塞進 `summary` 或 `build` 字串：writer 得到一團泥，分不出要寫哪一面，也無法逐面填。
- 外層再包 `sub_attrs`：多一層而沒有規則可守。
- 掛進 `Character.Sexual` 或 intimacy profile：那是動態反應層；靜態形貌每次場面生成都要重算。
- 維持兩個新物件 `additionalProperties: false`：L009 在 diff scope 會擋下。
- 把 13 條 glossary 的 layer 改 dramaturgy 以避開 layer-report：層級語意不對，且報告只是 report-only。

## Consequences

- `Character.Body` 不再拒絕未知鍵；這是 L009 要求的既有債，非本次新放寬。
- `scripts/schema-guide-rules.mjs --layer-report` 會把這 13 條列成 mismatch（詞彙啟發式不認得解剖詞）；只報告，不阻擋。
- `persona-map.md`（12 份 skill 副本）與 `character.module.schema.json`（3 份 skill 副本）須經 `sync-shared-assets.mjs --apply` 同步；skill 副本為 gitignored 產物，不入提交。

## Verification

- `node scripts/annotate-oh-story-schemas.mjs --check`：schemas 229、missing full paths 0、not Chinese 0、exit 0。
- `node scripts/check-oh-story-schemas.mjs`：diff-scoped 0 findings（含 L009）、exit 0。
- `node --test scripts/tests/oh-story-schemas.test.mjs scripts/tests/schema-consistency.test.mjs scripts/tests/character-schema.test.mjs`：7＋13＋6 tests 全綠。
- 以 `shared/scripts/json-schema.js` 的 `validate` 對含兩個新段的 `Character.Body` 實例驗證：0 errors。
