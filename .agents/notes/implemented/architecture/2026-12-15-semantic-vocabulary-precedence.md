# Agent Note: Schema 命名的語意優先序

Status: Implemented

## Problem

Oh Story 現在有 86 個 kind、560 個屬性名。命名審計回報 84 組「同名不同形」，詞彙表則是一詞一義卻沒有說清楚：同一個概念在三個語意層裡該聽誰的。

- 戲劇編劇學（dramaturgy）：事實、認知、揭露、節拍、弧線、翻轉、代價。
- R-18 日式小說（ERO、Hentai、Adult scene）：場景、參與者、同意、行為、興奮、敏感、性癖、界線、事後。
- CK3（Politics、Alliance）：持有者、派閥、氏族、位階、關係、觀感、同盟、法規、階段、效果、觸發。

沒有優先序時，同一個欄位會同時被三層拉走：`source` 可以是檔案路徑（CK3 的引用）、認知來源（戲劇），也可以是成人場景的出處。

## Proposal

命名時依序套用，前者贏：

1. **ID（x-tag suggested）**：跨檔引用一律用 `Ref` 或 `XTagId`，不用檔名、顯示名或日文名。身分先於語意。
2. **戲劇編劇學**：概念本身用戲劇詞彙（`fact`、`belief`、`reveal`、`beat`、`turn`、`stakes`、`payoff`）。
3. **R-18 日式小說**：涉及成人內容時用其術語（`consent`、`intensity`、`sensitivity`、`limit`、`aftercare`），但欄位仍寫英文 snake_case。
4. **CK3**：資料語法用 CK3 的形狀（id 指向 catalog、封閉 enum、純量地圖、`holder`、`scope`、`trigger`／`effect` 分離）。

改名判準沿用 2026-12-14 的審計：只有當同一個名字在同一個視角裡承載兩個詞彙表定義不了的概念時才改；碰撞數本身不是理由。

### 已套用（2026-12-15，knowledge 家族）

- `tracking-knowledge.sections.character_id` -> `holder_id`：持有者是 CK3 概念，且可以是 `faction:<id>`，不只是角色。
- `tracking-knowledge.sections.fact` -> `statement`：與 `knowledge/v1` 的 `Fact.statement` 同一個詞。
- `tracking-knowledge.sections.source` -> `learned_from`，`knowledge/v1` 的 `Belief.source` 同步改名：`source` 是泛用詞，這裡專指認知從哪裡來。
- `tracking-knowledge.sections.belief`（布林）移除：由 `state` 取代；舊資料在物化時讀成 `believes_true`／`believes_false`，只寫新名。
- `concept.$defs.Apply.target` -> `target_kind`：那裡存的是目標類別（character／faction／species），不是 target 物件；`settings-compile.js` 同步改名。
- `premise` 的 `Direction.audience` 與 `AdultProfile.audience` 合併成 `$defs.Audience` 一份值集：兩個同義欄位在同一份文件各留一份 enum，正是「一詞多義」的來源。
- `AdultProfile.rating` 改 `content_rating`，與 `Direction.content_rating` 共用 `$defs.ContentRating`（general／r18／explicit）；`CharacterVoice.rating` 改 `explicitness`，因為它是聲音表演的露骨程度，不是書的分級。
- `concept`、`chronicle`、`chronicle-projection` 的日期 `from`／`to` 改 `active_from`／`active_until`，與 `world.Law` 一致；`settings-compile.js` 的 phase 讀寫與 projection range 同步。
- `faction.$defs.Stance.position` 改 `attitude`：外層已經是 `stance`，內層不該再叫 `position`。
- tracking 的讀者層與角色層分名：角色層 `knowledge` 改 `beliefs`（tracking-character、tracking-state snapshot、knowledge-report、tracking-commit 三份、proposal、tracking-project、knowledge_report）；讀者層 `reader.knowledge` 改 `reader.belief`，時間軸 `reader_knowledge` 改 `reader_belief`（含 migration-map、glossary、presets、build_writer_prompt）。
- 分類詞：`concept`／`chronicle`／`class-chronicle` 的 `class` 改 `topic`（它同時是檔名，且 `class` 是語言關鍵字）；`type`、`category`、`group` 保留，因為每個都在自己的父物件內有單一語義，碰撞只是不同 kind 的情境差異。

### 已裁定的其餘碰撞

- adult 家族、tracking 讀者／角色層、時間欄位、`class` 都已套用，見上。
- `type`、`category`、`group` 保留：它們各自在自己的父物件內只有一個語義，跨 kind 的碰撞是情境差異，不是一詞多義。
- 其餘碰撞（`status`、`action`、`adult`、`apply`、`cost`、`counts`、`effects`、`identity`、`items`、`places`、`schema_version` 等）維持原名，理由同 2026-12-14 的審計：改名只會換成另一個泛用詞，並破壞持久化契約。

### 簡化方向

這是小說生成器，不是遊戲模擬器。schema 只描述寫作需要的事，不建立遊戲用的完整狀態機。

- 一個值若對整本書都一樣，而每個角色都重複一份，就只存一次在 premise。
- 已套用：`content_rating` 保持單一有序 enum（general < r18 < explicit），並把 `CharacterAdultAttributes.limits` 移到 `premise.adult_profile.limits`。
- 已套用：移除 `CharacterAdult.attributes` 包裝，`adult` 的鍵放在同一層（`body`、`sensitivity`、`cues`、`intimacy_profile_id`、`notes`）。
- 下一個判斷同樣的問題時，先問「這個欄位會讓某一段文字寫得更好嗎」，答不出來就不要加。

## Alternatives considered

- 一次改名全部 560 個屬性：會同時動到持久化書稿、腳本、測試、文件與 plugin 的 lib 副本，而且多數改名只是換一個同樣泛用的詞。
- 完全不改：`knowledge-report` 的一份文件裡已經有兩個 `id`、兩個 `source`、兩個 `text`，那是真正的一詞多義。
- 以 R-18 術語優先：會把通用 kind 的欄位染成成人專用詞，一般向書籍也得背這些名字。

## Risks

- 三層的詞會混用；`field-glossary.json` 必須是唯一對照。
- 日文術語轉英文時會漂移；id 仍是英文，日文只放顯示欄位。
- 每一波都要有讀取端正規化，否則舊書稿驗證失敗。

來源：2026-12-15 的命名審查（`scripts/audit-schema-naming.mjs`）；`.agents/notes/implemented/architecture/2026-12-14-schema-property-naming.md`；`docs/DATA-CONTRACT.md`。
