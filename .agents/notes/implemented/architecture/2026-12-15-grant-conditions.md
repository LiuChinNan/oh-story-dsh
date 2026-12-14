# Agent Note: 通用授予條件（GrantCondition）

Status: Implemented

## Problem

條件邏輯在每個介面各長一套：species／faction 的 `grants_traits` 只能無條件授予；事件與決策的 `conditions` 是一組固定鍵（traits_any、skills_min、age_min 等），加一種事實就要改 schema 與驗證器；概念的 `apply` 永遠套用，無法表達「只有符合某些條件的目標才套用」。作者要的是通用寫法，例如 `age > 20`、`gender == female`。

## Decision

在 core 定義一份遞迴的 `GrantCondition`：`all`／`any`／`not` 組合，葉節點是 `{ field, op, expected }`；`op` 是 `eq`、`ne`、`gt`、`gte`、`lt`、`lte`、`in`、`exists`。不解析字串運算式，避免自製 parser 與 eval。共用腳本 `grant-condition.js` 負責語意，schema 負責形狀。

三個使用者：

- `species.grant_conditions` 與 `faction.grant_conditions`：以特質 id 為鍵；沒有列出的特質照常授予，列出的條件不成立就不授予。有效特質仍在讀取時推導，不複製進角色檔。
- 事件與決策的 `conditions.expr`：與既有具名條件並存，全部都要成立；事件寫進角色 `history` 時實際評估。
- 概念的 `apply.when`：設定編譯時評估，可用目標概念的 `class`、`name`、`status`、`type`、`subtype`，以及角色 frontmatter 的 `age`、`gender`、`role`。不成立時只保留效果文字，`apply` 記為 null。

`gender` 不進 `PersonState`：它是靜態身分，個人狀態沒有消費者需要它；只有概念套用會用到，而那裡本來就在讀角色 frontmatter。story-sim 的 fact 集合因此沒有 gender，條件寫了也只會是不成立。

不存在的 fact 一律視為不成立，只有 `exists` 能分辨有無；這樣打錯字不會誤授予。

## Alternatives considered

- 字串運算式（`age > 20`）：需要 parser、型別規則與錯誤定位，还会變成一个小型程式語言；結構化 JSON 交給 schema 驗證即可。
- 每個介面各加專用欄位：現有 `conditions` 就是這樣長出來的，每加一種事實都要改三處。
- 把 `gender` 加進 `PersonState`：只為了讓 story-sim 條件能寫 gender，卻把靜態身分塞進會變動的追蹤檔；概念套用直接讀 frontmatter 更貼近來源。
- 條件不成立時丟棄整個效果：作者寫的敘事文字會消失；保留文字、只跳過機械套用比較安全。

## Consequences

- 一個條件語言、一份 schema、一份評估器；新 fact 由各介面的 fact map 決定，不用改 schema。
- 條件的「真假」取決於評估時的事實集合；同一句話在不同介面可能不成立，文件要寫清楚每個介面的 fact。
- 事件條件目前在寫入 history 時檢查，卷綱排程不會先用 `expr` 篩事件。
- `apply.when` 需要角色 frontmatter 才能用 `gender`／`age`；找不到同名角色時只有概念層 fact。

## Verification

- `story-sim`：`grant_conditions` 依 age 授予、缺 fact 不授予；條件鍵不在 `grants_traits`、未知 fact、未知技能都被拒絕；事件 `expr` 在 age 18 不成立、21 成立。
- `settings-compile`：`apply.when` 在 gender=female 且 age=21 時保留 apply，gender=male 或 age=18 時為 null；未知 fact 在 `check` 報錯。
- `pnpm test:story-sim`、`pnpm test:settings-compile`、`pnpm test:schema-consistency` 全過。
- `pnpm verify`：退出 0。
