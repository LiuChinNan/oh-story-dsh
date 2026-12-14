# Agent Note: 角色狀態容器（static_traits 與 dynamic_traits）

Status: Implemented（第一批已完成；2026-12-13 製作人更正：intimacy 是角色之間的關係，改記在 relations，不進容器；2026-12-14 補上 resource kind、封閉聯集測試與舊 traits／skills 的形狀遷移）

相關：`.agents/notes/proposed/architecture/2026-12-13-learned-skills.md`（技能等級制）。

## Problem

角色檔目前有 `traits`（人格特質 id 陣列）、`skills`（等級制技能陣列）、`abilities`（CK3 六項天賦）、`wishes`（渴望）、`intimacy`、`resources` 等各自為政的欄位。每加一種「角色身上會變的東西」就要加一個頂層欄位、一段驗證器與一組測試。作者問的是：能不能用一組 static／dynamic 容器收斂這些概念。

## Proposal

原則是「容器可以合，型別不能丟」：`dynamic_traits` 必須是封閉的 discriminated union，每個 kind 有自己的必填 payload，不得自由加欄位。

```json
"static_traits": ["brave", "loyal"],
"dynamic_traits": [
  { "kind": "skill", "id": "japanese", "level": 2, "since_chapter": 3 },
  { "kind": "condition", "id": "wounded", "since_chapter": 12, "severity": 2 },
  { "kind": "title", "id": "court-scholar", "since_chapter": 20 }
]
```

- `static_traits`：人格傾向，很少變；等同現在的 `traits` 改名。
- `dynamic_traits`：可獲得、可升級、可失去的角色修飾；共用 envelope `{kind, id, since_chapter?, note?}` 加各 kind 的 payload。
- `kind` 是封閉 enum。第一批除了 `skill`，還收 `condition`、`job`、`faction-role`、`resource`，因為它們都是角色會得到、改變、失去的東西。
- 共同 envelope：`kind`、`id`、`since_chapter?`、`until_chapter?`、`note?`；各 kind 再加自己的必填 payload。
  - `skill`：`level`（catalog 等級）。
  - `condition`：`severity`（1–5），`id` 是自由 id（例如 `wounded`、`cursed`）。
  - `job`：`employer`、`income`；`id` 是職務 id（例如 `bookstore-clerk`）。
  - `faction-role`：`id` 必須是 catalog 的 faction id，`role` 是 `leader`／`officer`／`member`；同一派閥只能有一個角色。
  - `resource`：`id` 是 `money`／`power`／`influence`，`amount` 是整數（金錢可為負，代表負債）。
- 知情程度分兩軸，不合成一個 `visibility`：`awareness`（known／subconscious／denied，自己知不知道）與 `visibility`（public／secret，別人知不知道）。`static_traits`、`dynamic_traits`、`wishes` 都適用；只有部分人知道時交給 `secrets`。
- 每個 kind 一份 `$defs`，用 `oneOf` 組合；驗證器按 kind 分派，不做通用欄位猜測。

### 誰是真相

- **派閥身分**：以角色檔的 `faction-role` 為唯一真相；刪掉現在的頂層 `faction`，也刪掉 `Faction.leader`／`members`，避免三份名單。需要列表時由程式彙總。
- **金錢與權力**：以 `dynamic_traits` 的 `resource` 為唯一真相；第二批刪掉頂層 `resources`。不要在兩邊各記一份。
- **工作**：`job` 只記職務與雇主；薪水是 `income` 欄位，不自動累加到金錢，避免模擬。

### 簡化批次

- 第一批（低風險）：`traits` → `static_traits`；`skills` → `dynamic_traits(kind: skill)`；NPC 生成、事件效果、測試、角色卡範例同步。
- 卷綱事件是 dynamic_traits 的推進來源：`plan apply` 套用事件 effects，見 `2026-12-13-story-sim-tracking-merge.md`。
- 第二批（中風險）：刪掉頂層 `resources` 與 `faction`（已由 `dynamic_traits` 接管）；評估 `intimacy` 是否搬進容器，成年門檻與 `adult-only` 檢查必須原樣保留。
- 不搬：`wishes` 是目標不是狀態；`abilities` 是天賦不是特質；`relations`、`history`、`secrets` 各有生命週期與參照規則。

## 落地狀態

- `DynamicTrait` 是封閉 `oneOf`；每個 branch 的 `kind` 是 `const`。測試比對 schema 的 kind 集合與驗證器 `DYNAMIC_TRAIT_KINDS` 完全相等，新增 kind 必須兩邊同時改。
- `resource`：`id` 限 `money`／`power`／`influence`，`amount` 是整數；只有 `money` 可為負。`plan apply` 會把事件效果寫進 `dynamic_traits`，catalog 的 `resource:` 效果鍵用同一組 id（舊 demo 的 `wealth` 已改為 `money`）。
- `job` 的 `employer` 與 `income` 都由驗證器檢查，不再只靠 schema。
- 舊角色檔的 `traits`（字串或物件陣列）與 `skills`（陣列）由 `migrate-keys` 轉成 `static_traits` 與 `dynamic_traits`；舊的數值技能表（0..100 物件）拒絕自動轉換，因為無法回推 catalog 等級。
- `PersonState` 沒有頂層 `resources` 或 `faction`；資源只存在 `dynamic_traits.resource`，派閥身分只存在 `dynamic_traits.faction-role`。
- 2026-12-14 製作人裁定：不把同一 `kind:id` 拆成不重疊的時間段；一個 `kind:id` 仍只有一個條目，重複即拒絕。

## Alternatives considered

- 只改 `traits` → `static_traits`，`skills` 不動：改動最小，但沒有回答「容器」的需求。
- 把 `skills` 直接改名 `dynamic_traits` 而不加 discriminator：名字變泛，schema 沒變簡單，消費者仍要假設它是技能；一旦塞入第二種東西就會有隱性欄位。
- `abilities` 搬進 `static_traits`：不採。`static_traits` 是離散的 id 成員清單，`abilities` 是六個有界分數（0..100）；把分數塞進特質容器會逼 `static_traits` 變成帶數值的通用 map，失去封閉驗證，也讓 static／dynamic 的界線變模糊。`abilities` 保留為固定六鍵的分數物件。
- 用 `states` 當容器名（傷勢、頭銜、心結都是狀態）：語意更貼近小說，但與 `static_traits` 不成對；若要對稱就用 static／dynamic。

## Risks

- Junk drawer：容器一開，所有東西都想塞進去，最後每個消費者都要 switch，總複雜度不減。
- `dynamic_traits` 若允許未定義的 kind，schema 驗證會退化成只驗 envelope。
- 改名會動到 PersonState、NPC、事件效果、角色卡、測試與文件；舊資料要用 migration map 轉換，不能只靠 migrateKeys 猜形狀。
- `intimacy` 搬進容器時，成年門檻與 `adult-only` 檢查不能因為容器而漏掉。

## Verification

- 每一批都要有：合法值、每條拒絕規則（未知 kind、缺 payload、重複 id、成年門檻）與冪等重跑測試。
- `pnpm test:story-sim` 全綠，最後 `pnpm verify`。
