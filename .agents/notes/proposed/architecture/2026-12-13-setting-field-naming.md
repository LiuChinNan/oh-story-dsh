# Agent Note: 用劇本學、CK3 與 STE100 命名設定欄位

Status: Proposed

## Problem

六個 undecided 段落（character 的 identity／dramaturgy／relations／arc，world 的 laws，premise 的 benchmarks，prose-style 的 rhythm）不是沒有資料，而是沒有穩定的欄位名。要一次把名字定下來，並分清哪些是可抽取、哪些是作者撰寫、哪些是量測而來的。

## Naming rule

- **劇本學**決定概念：want、need、obstacle、stakes、turn、reveal、arc、beat、tenor、deixis。
- **CK3** 決定資料語法：id 加 catalog、純量地圖、封閉 enum、關聯以 id 指向。
- **STE100** 決定字面：短、具體、名詞短語、一個概念一個詞、不用 `data`／`info`／`value`／`manager`。

## Proposal

### character.identity

- `name`：顯示名。
- `aliases[]`：其他稱呼。
- `role`：`protagonist`、`antagonist`、`supporting`、`minor`。
- `archetype`：選填，戲劇原型（`mentor`、`trickster`、`shadow`）。
- `age`：整數。
- `gender`：`female`、`male`、`nonbinary`、`unknown`。
- `clan_id`：指向 `faction:<id>`，CK3 的 dynasty 類比。
- `rank_id`：地位 catalog id，不叫 `title`。
- `school_status`：`high_school`、`university`、`working` 等。
- 不放 `adult_only`：成年資訊只在 `adult` 段落，避免兩份真相。

### character.dramaturgy

- `want`：外顯目標。
- `need`：內在功課。
- `obstacle`：阻擋 want 的具體力量。
- `stakes`：失敗會失去什麼。
- `secret`：隱藏事實。
- `wound`：造成防衛的過去。
- `turn`：局面反轉的那一刻。
- `means`：可用的手段。
- `cost`：使用手段的代價。
- `arc_id`：指向 `arc[]` 的 id。

### character.voice

從 wenyi 的 `pragmatics` 借形狀：

- `register`：語域。
- `person`：`first`、`third`。
- `tenor`：對誰說、怎麼說。
- `deixis`：自稱與稱呼。
- `stance`：態度。
- `modality`：確定性。
- `target_voice`：要避免的語感。

### character.relations

- `edge_ids[]`：只存 `relationship-map` 的 edge id。
- 不在角色卡重存類型、傾向、現狀；那會是第二份真相。

### character.arc

- `[{ id, beat, chapter, change }]`。
- `beat` 是戲劇單位，不是摘要。

### world.laws

- `id`：穩定 id。
- `statement`：規則本身。
- `scope`：適用範圍。
- `active_from`：生效的故事時間。
- `active_until`：失效時間或 null。
- `phase`：可變階段制。
- `effects[]`：效果。

`active_from`／`active_until` 對應概念檔規格的生效／失效；不是散文。

### premise.benchmarks

- `[{ work_id, source, why }]`；`source` 是 `external` 或 `internal`。
- 沒有對標時寫 `[]`，不是省略。空陣列是明確答案：「沒有對標」。

### prose-style.rhythm

- `sentence_median`：整數，從正文量測，不由作者猜。
- `paragraph_max`：整數，量測。
- `dash_per_1k`：數字，例如 0.5。
- `scene_warn_at`：整數，超過就提醒。
- `note`：文字補充。

數值欄位必須是數字。`每千字不超過 0.5 處` 要寫成 `dash_per_1k: 0.5`，不是字串。

## What can be filled now

- 可從 Markdown 抽取：`premise.benchmarks`（無對標就 `[]`）、`prose-style.rhythm.dash_per_1k`、`world.laws`（概念檔的生效／失效／效果）。
- 需作者撰寫：`dramaturgy` 的 want／need、`arc`、`identity.archetype`。
- 需量測：`rhythm.sentence_median`、`paragraph_max`。
- 保持 undecided：`identity.role` 若原文沒有可靠來源。

## Adversarial review

- `archetype` 與 `role` 可能重疊；兩個都留會讓人不知道填哪個。`role` 是必填，`archetype` 只在真的不同時填。
- `relations` 存 id 會多一層查詢；但它換來單一真相，值得。
- `rhythm` 的數值若用猜的，會比沒有更糟；標成量測或 derived。
- `laws` 的 `active_from`／`active_until` 是故事時間字串，不是日期型別；不要假裝它是 ISO 日期。

## Current status

2026-12-23 對照現行 schema 的裁定；本節取代上方同項目的提案。相關歸屬決定見 `.agents/notes/implemented/architecture/2026-12-22-domain-profile-ownership.md`。

- 已落地：`voice.deixis` 進 `Character.Voice`；`role` 進 `Character.Dramaturgy`，frontmatter 的 `role` 是投影。
- 已改位置：`tenor` 在 `core.Narration.tenor`，不在 voice；它是人際距離，屬關係與敘述層。
- 已有其他 owner，不再新增：`clan_id` 由 `FactionRoleEntry.target_id` 擁有；`rank_id` 由 `Faction.Title` 擁有，地位差派生不儲存；`school_status` 由 `StudentEntry` 擁有。
- 已被 `2026-12-22-domain-profile-ownership` 取代並裁定不做：`archetype`（標籤，無驗證分支）、`voice.stance`（同字已有政治與散文兩義）、`modality`（逐句而非角色屬性）、內嵌的 `arc`（beat 屬大綱）。
- 已定：`aliases` 只由 frontmatter 擁有，identity 不加；`arc` 不存欄位，從 `character_changes` 與 `Character.State.history` 派生。

## Risks

- 欄位變多，作者可能只填幾個；required 只放真的要有的。
- 中文標題與英文欄位名會漂移；以 migration-map 為單一對照。
- 日後若要改 `title`／`rank` 的詞，會動到多個 kind；先定 glossary。

來源：`github.work.wenyi/state` 的 `analysis.json`；`github.work.novel.antqueen_2029` 的角色卡、概念檔規格、文風；CK3 `common/`；本 repo 的 `migration-map.json`。
