# Agent Note: 剩下的同名不同形欄位：逐組裁定

Status: Implemented

## Problem

`pnpm audit:naming` 現在是 103 kinds、633 個屬性名、120 組同名不同形。2026-12-16 的元任務筆記把「其餘同名異義欄位逐文件改名（`adult`、`entries`、`state`、`source`、`action`、`effects`）」列為目標 4；這六個名字現在都已不在碰撞清單裡，剩下的是另一批：

- 4 種以上：`id`（9）、`status`（7）、`schema_version`（6）、`places`（5）、`desires`、`items`、`notes`、`op`、`outcome`、`reader`、`stance`。
- 3 種：`apply`、`at`、`audience`、`awareness`、`category`、`chapter`、`characters`、`cost`、`counts`、`factions`、`from`、`goal`、`group`、`hidden`。

不是每一組都要改。`2026-12-15-semantic-vocabulary-precedence.md` 的判準是：只有同一個名字在同一個視角裡承載兩個詞彙表定義不了的概念時才改；碰撞數本身不是理由。`type`、`category`、`group` 已裁定保留；promise、open-thread、secret 的 `status` enum 也已裁定不合併。

沒有清單就無法分辨「情境差異」與「真正的一詞多義」，每次都要重讀審計輸出。

## Proposal

先分類，再只改真正的一詞多義。逐組標一類並寫理由：

- keep：同一名字在不同 kind 的父物件內只有一個語意。例如 `id` 依所在文件是 x-tag、slug 或 identifier；`schema_version` 是各 module 的版本常數。
- rename：同一個名字在同一視角裡有兩個意思。優先處理 `places`（`World.State.places` 是字串陣列，`Catalog.PlacesDocument.places` 是 `Place` 物件，`visual-setting.places` 又是另一種）與 `reader`（`tracking-event.reader` 是物件，`Knowledge.Fact.reader` 是揭露狀態）。
- split：一組裡混了「資料」與「身分」兩種角色，先拆型別再命名。

改名依 `2026-12-15-semantic-vocabulary-precedence.md` 的優先序：身分先於語意，戲劇詞先於 R-18，R-18 先於 CK3 語法。每一組的裁定寫進 `field-glossary.json`，一次一個 commit。

產出：`docs/reference/schema-name-collisions.md`，一行一組，格式 `名稱 類別 形狀數 理由`，並標計數口徑（屬性名實例，含 skill 副本去重前／後）。

## Alternatives considered

- 一次改完 120 組：會動到持久化契約、腳本、測試與各 skill 副本，且多數只是情境差異。
- 全部保留：等於承認沒有判準，下一次審計還是同一批問題。
- 只改 `id`：它是最大的一組，但多數差異是視角造成的，改了反而讓身分更難讀。

## Risks

- 分類可能把機器讀取的欄位誤判成情境差異；每次改名要指出 consumer 與測試。
- skill 副本會讓計數重複，清單必須標口徑並去重。
- 改名會破壞已存的書稿；每一批要有讀取端正規化與遷移別名。

## Verification

- `pnpm audit:naming` 的每組都在清單裡，且沒有未分類的組。
- 每批改名：相關 schema 測試、`pnpm assets:check:shared` 與 `ael check --strict --depth` 綠燈。

來源：`pnpm audit:naming`（2026-12-22）；`.agents/notes/proposed/architecture/2026-12-16-meta-task-goals.md` 目標 4；`.agents/notes/implemented/architecture/2026-12-15-semantic-vocabulary-precedence.md`。
