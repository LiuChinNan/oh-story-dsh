# Agent Note: 依 schema 物件建立 *build-* skills

Status: proposed

## Problem

目前 schema 是權威，但沒有對應的「建立者」。角色有 `character-designer` 這個 Role 可以設計角色，其他主要物件（faction、world、item、place、knowledge、relation、secret 等）卻只能靠通用的寫作 skill 或作者手寫 JSON。這造成三個問題：

- 同一個物件在不同 skill 裡被寫成不同形狀，事後才由 schema 驗證擋下。
- 第二層被引用的 `$defs`（例如 `Character.Profile` 裡的 `Intimacy.Profile`、`Relation.Edge`、`SkillEntry`）沒有單一建立入口。
- 沒有地方集中說明「建立這個物件時要讀哪些 schema、哪些欄位是身分、哪些是可選段落」。

## Proposal

為每個主要 schema 物件建立一個 `*build-*` skill，參考 `character-designer` 的 Role 模式：一份 craft 定義、一張「任務 → 讀哪份 reference」的表、以及對應 schema 的明確輸出契約。

分組以 11 個 module 為軸，不為 94 個 kind 各建一個 skill：

- `build-character`：`Character.Profile`、`Character.State`，含 `Intimacy.Profile`、`SkillEntry`、`Relation.Edge` 等第二層引用。
- `build-faction`：`Faction`、`Faction.Role`、`StanceValue`、`Title`、`grants_traits`。
- `build-world`：`World` 與內嵌的 `World.Law`、`World.Mechanic`、`World.AdultPlace`、`World.AdultInstitution`。
- `build-item`、`build-place`：`Item`、`Place` 與它們的 catalog 文件。
- `build-knowledge`：`Knowledge.*`、`Belief`、`Secret`。
- `build-relation`：`Relation.Edge`、`Relation.Document`。
- `build-narrative`：`Volume.Plan`、`Volume.Slot`、`Sequence`、`Sequence.Scene`、`ChapterCard`、`Storyboard`、`ScenePlan`。
- `build-tracking`：tracking 各 entry（character、faction、world、event、promise、timeline、record）。
- `build-simulation`：`Trait`、`Skill`、`Sim.Event`、`Sim.EventOption`、`Decision`、`Scale`。
- `build-registry`：`Catalog.Document` 與各目錄文件。
- `build-review`：`Candidate.*`、`Review.Document`。
- `build-setting-singletons`：`Premise`、`Synopsis`、`ProseStyle`、`RelationshipMap`、`VisualSetting`、`ImagePromptSet`。

每個 builder 的共同契約：

- 輸入是 `skill-io` 的 `InputCommon` 加 `request`，輸出是 `OutputCommon` 加 `run_status`／`summary`。
- 讀自己的 kind schema 與它直接引用的 module `$defs`；module 依賴用 `scripts/schema-module-graph.mjs` 取得，不手抄。
- 身分欄位依 `scripts/schema-id-identities.json` 與 `docs/DATA-CONTRACT.md` 的規則：entity 用 `XTagId`，詞彙用 `Slug`，序列用 `serial_id`。
- 會改到書的輸出先寫成 `story-proposal`，`run_status: pending_accept`，由作者 accept／reject。
- 每個 builder 都有對應的 schema 讀寫測試與一個最小 fixture。

## Alternatives considered

- 一個通用 `build-document` skill 加 kind 參數：拒絕。每個物件的 craft（角色的動機鏈、派閥的權力結構、世界的法則）不同，通用 skill 會變成巨大的 kind switch。
- 為 94 個 kind 各建一個 skill：拒絕。大量 kind 只是同一 aggregate 的段落視圖，會製造 94 份幾乎相同的 prompt。
- 只寫文件、不建 skill：拒絕。現況就是這樣，形狀漂移已經發生過。

## Risks

- skill 數量會從 21 增加到 30 以上，manifest、routes 與文件都要同步。
- builder 之間可能重複同一段 craft 規則；需要一份共用的 reference，而不是各自複製。
- 若 builder 直接寫書而不經 proposal，會繞過 accept／reject 帳本；輸出契約必須強制 `pending_accept`。
- 目前沒有為每個物件準備最小 fixture；先建 fixture 再建 skill，否則測試只能驗形狀。

## Verification

尚未實作。這是一份 pending 的提案；下一個可執行的切片是先做 `build-character`，以 `character-designer` 的 reference 表為模板，並用現有的 character schema 與 fixture 驗證。

來源：2026-12-18 的 schema builder 討論；`character-designer` Role、`scripts/schema-module-graph.mjs`、`scripts/schema-id-identities.json`。
