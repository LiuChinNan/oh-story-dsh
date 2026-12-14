# Agent Note: Schema 命名審計（語意對齊）

Status: Implemented

## Problem

製作人要求「ALL schema namings to matching semantic meanings」。實際上 schema 裡的 id 有兩種用途：一種是身分值（x-tag、slug、catalog id），一種是欄位名（property、`$defs`）。把兩者混成「全部改成 x-tag id」會破壞可讀性與既有契約。真正要問的是：哪些名字失去了語意、哪個概念有兩個名字、哪個名字指向錯的視角。

## Proposal

用 `hai-naming` 的觀點（一個概念一個詞、名字描述擁有權而不是機制）與 `entity-model-auditor` 的五個切面（該不該存在、可否推導、放哪裡、是否被解讀、儲存形式）逐項分類。目前結論：

已審查、建議保留：

- `PersonState.character`：它是角色 slug，檔名必須與它一致；雖然與 `Character` 實體同名，但在此文件內是明確的身分欄位。改名要動整個追蹤管線，收益不足。
- `Wish.target_kind`、`AversionEntry.target_kind`：比 `kind` 精確。`kind` 是條目自己的類別；`target_kind` 是「被指向對象」的類別，兩者不是同一個概念。
- `Relation.target`：關係一定是角色對角色，`target` 在此沒有多型歧義；若要動，屬於第三批的大遷移。
- `Decision.requirements`：它與事件的 `conditions` 共用型別但允許 `characters_min`／`relations_min`，名字點出「成立必須滿足」的差異。
- `History.event`、`History.option`：在 history 條目內語意清楚；加 `_id` 只是一致性，遷移成本大於收益。
- `Conditions.tracking`：名字偏泛，但它是既有外部契約；先補描述，不急著改名。

已改、依風險分批（全部完成）：

- 第 0 批（schema 內部，無資料遷移）：`AgeGate` → `AdultGate`（它管的是成人門檻，不只是年齡）。
- 第 1 批（個人狀態與卷綱的鍵）：`RelationIntimacy.intimacy_profile` → `intimacy_profile_id`；`history[].event` → `event_id`、`history[].option` → `option_id`；`VolumeSlot.option` → `option_id`。`migrate-keys` 會轉換舊名，衝突時拒絕猜測。
- 第 2 批（設定概念）：`four_states` → `composure_states`。`migration-map.json` 與 `field-glossary.json` 同步。
- 第 3 批（跨管線身分）：`PersonState.character` → `character_slug`、`Relation.target` → `target_character`。實際只有 story-sim 與其測試直接讀寫個人狀態欄位；tracking_commit、proposal、bible 讀的是條目檔或透過 story-sim，DSH 介面沒有直接讀取。舊檔由 `migrate-keys` 轉換。

不做：

- 把所有 `id` 改成 `x_tag_id`。全 schema 有 42 個 `id` property，多數是 catalog slug、場景、派閥，不是 x-tag；x-tag 是身分值，不是欄位命名方式。
- 把 `$defs` 改成 x-tag id。`$defs` 是型別名，不是身分。

## Risks

- 第 1–3 批都是持久化格式變更；舊書沒有遷移就會讀不到欄位。
- 全域鍵改名（`migrateLegacyKeys`）沒有上下文，可能誤改其他文件的同名字段；遷移要按文件類型與路徑做。
- 改名後同步文件、schema 副本與測試若漏一處，會出現「程式新名、schema 舊名」的漂移。
- 第 3 批會影響作者面與 DSH 介面；沒有回滾演練不應動工。

## Verification

- 第 0 批：`pnpm test:schemas`、`pnpm test:schema-consistency`、`pnpm docs:api:check`。
- 第 1–3 批：`story-sim key migration` 覆蓋舊 `character`／`target`／`event`／`option`／`intimacy_profile` 轉換與冪等重跑；`pnpm test:story-sim`、`pnpm test:story-lint`、`pnpm test:schema-consistency`。
- 最後 `pnpm verify` 退出 0。
