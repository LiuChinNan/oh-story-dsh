# build-kit persona map

build-* skill 的部門 persona 映射，唯一一份。行粒度是 schema 領域物件（`$defs` 名），persona 等於一個電影電視工業職稱，真相源是 `packages/knowledge/oh-story/roles/<card>`（一卡一職稱，動態讀取，不複製本文）。

規則：

- 每個領域物件只准一個主責部門；其他部門只能以建議身分提供意見，不得直接出鍵值。
- `identity` 層的路徑（完整鍵路徑 glossary 的 `layer`）不進任何部門的問題池，由 `x-tag.js` mint 自動生成。
- 本版完整覆蓋全部 11 個 module 與信封，以及 `scripts/schema-modules.json` 的全部 190 個 owned `$defs`；`scripts/tests/guide-word-atlas.test.mjs` 擋住任何漏映射。單例 kind 只收 premise（architect 部門），其餘單例 kind（synopsis、prose-style、relationship-map、visual-setting、image-prompt-set）維持既有 story-architect／story-proposal 流程，build-setting-singletons 擴段前先補映射。
- 卡的狀態：`ready` 已存在於 roles/；`new` 本刀新增；`planned` 尚未起草，該部門的鍵樹段在卡落地前一律回報 blocked，不得自由發揮。
- 外部 preset（oh-story-personas 名冊、novel-council §11）由它們自己的名冊與產生器重生；`preset` 欄記錄外部收錄現況，缺收錄不是缺卡。

```json persona-map/v1
{
  "schema": "build-persona-map/v1",
  "covered_modules": ["character", "core", "intimacy", "knowledge", "narrative", "registry", "review", "rules", "simulation", "social", "tracking", "world"],
  "pending_modules": [],
  "departments": [
    {
      "department": "casting",
      "persona": "選角統籌",
      "card": "casting-director.md",
      "status": "new",
      "preset": "not-rostered",
      "builders": ["build-ensemble", "build-character"],
      "objects": ["Character.Identity", "Character.Body", "Character.BreastDetail", "Character.Hair", "Character.Eyes", "Character.Face", "Character.Build", "Character.Breasts", "Character.NippleDetail", "Character.AreolaDetail", "Character.PelvicRegion", "Character.LabiaMajora", "Character.LabiaMinora", "Character.ClitorisDetail", "Character.AnusDetail", "Character.Pigment", "Character.Symmetry", "Character.SizeGrade"]
    },
    {
      "department": "costume",
      "persona": "服裝設計師",
      "card": "costume-designer.md",
      "status": "new",
      "preset": "not-rostered",
      "builders": ["build-character"],
      "objects": ["Character.Garment", "Character.Outfit"]
    },
    {
      "department": "intimacy",
      "persona": "親密場景協調員",
      "card": "intimacy-coordinator.md",
      "status": "new",
      "preset": "not-rostered",
      "builders": ["build-character", "build-narrative"],
      "objects": ["Character.Sexual", "FetishEntry", "Intimacy.Axis", "Intimacy.Layers", "Intimacy.Profile", "Intimacy.Consent", "Intimacy.Plan", "Intimacy.PlanCore", "Intimacy.Record"]
    },
    {
      "department": "character-craft",
      "persona": "角色設計師",
      "card": "character-designer.md",
      "status": "ready",
      "preset": "oh-story-character",
      "builders": ["build-character", "build-relation"],
      "objects": [
        "Character.Profile", "Character.RegisterNote", "Character.Current", "Character.CurrentCore",
        "Character.HistoryEntry", "Character.Dramaturgy", "Character.Psyche", "Character.Voice", "Character.StaticTrait",
        "Character.DynamicTrait", "Character.Wish", "Character.State", "Character.Init",
        "Character.Delta", "Character.DeltaLog", "Character.ComposureStates", "Character.SenseEntry",
        "Character.CueEntry", "Character.Species", "Character.HoldingResource", "Character.HoldingItem",
        "SkillEntry", "ConditionEntry", "JobEntry", "FactionRoleEntry", "StudentEntry",
        "ClaimEntry", "AversionEntry", "PlaceEntry", "RegionEntry",
        "Relation.Kind", "Relation.Politics", "Relation.Intimacy", "Relation.Edge", "Relation.Document",
        "Relation.Speech", "Speech.Voice", "Speech.Turn", "Character.Pragmatics"
      ]
    },
    {
      "department": "director",
      "persona": "分鏡導演",
      "card": "story-director.md",
      "status": "ready",
      "preset": "not-rostered",
      "builders": ["build-narrative"],
      "objects": ["Thread", "Promise.Thread", "Beat", "Beat.Dramaturgy", "Beat.Intent", "Beat.Intimacy", "Beat.Perspective", "Beat.Rejection", "Beat.RevealMove", "Chapter.Recent", "Chapter.Ref", "Volume.Slot", "Volume.Plan", "Trigger", "StoryboardStamp", "Dramatic", "Narration", "Status"]
    },
    {
      "department": "architect",
      "persona": "故事架構師",
      "card": "story-architect.md",
      "status": "ready",
      "preset": "oh-story-architect",
      "builders": ["build-setting-singletons"],
      "objects": ["Logline", "Question", "Text", "Identifier", "XTagId", "Slug", "IsoDate", "Notes", "Percent", "Severity", "Attitude", "Age", "HeightCm", "BodyCm", "ChapterNumber", "ChapterMark", "Chapter.Time", "Month", "MonthDay", "Period", "StoryDate", "SettingsLogId", "TimeSpan", "Ref", "CharacterRef", "PartyRef", "Abilities", "Attribute.Score", "Premise.Direction", "Premise.SellingPoint", "Premise.Benchmark", "Premise.Audience", "Premise.ContentRating", "Premise.AdultProfile"]
    },
    {
      "department": "reviewer",
      "persona": "一致性檢查員",
      "card": "consistency-checker.md",
      "status": "ready",
      "preset": "oh-story-consistency",
      "builders": ["build-review"],
      "objects": ["Review.Document", "Candidate", "Candidate.Accepted", "Candidate.Rejected", "RawInput", "Timestamp", "ReverseSettings.Entry", "ReverseSettings.Draft", "Review", "Review.Decision"]
    },
    {
      "department": "explorer",
      "persona": "故事資料查詢員",
      "card": "story-explorer.md",
      "status": "ready",
      "preset": "oh-story-explorer",
      "builders": ["build-registry"],
      "objects": ["Catalog.Document", "Catalog.Envelope", "Catalog.SchemaVersion"]
    },
    {
      "department": "producer",
      "persona": "監製",
      "card": "showrunner.md",
      "status": "draft",
      "preset": "not-rostered",
      "builders": ["build-faction"],
      "objects": [
        "Faction", "Faction.Role", "Faction.StanceValue", "Faction.State", "Title", "Title.tier",
        "Title.default_register", "Title.Domain", "Title.Register", "Title.Document", "Norm",
        "Culture", "Diction", "Diction.Parameters", "Culture.Document", "Diction.Document",
        "Faith.StanceValue", "Faith.Devotion", "Faith.Weight", "Faith.Scale", "Faith.Entry",
        "Character.Faith", "Religion.Diction", "Religion.Faith", "Religion.Stance",
        "Religion.Document", "Tracking.Religion", "Catalog.ReligionsDocument"
      ]
    },
    {
      "department": "world-art",
      "persona": "美術指導",
      "card": "production-designer.md",
      "status": "draft",
      "preset": "not-rostered",
      "builders": ["build-world", "build-item"],
      "objects": ["Place", "Terrain", "Senses", "Species", "World.State", "World.Fact", "Calendar.Event", "Month.Window"]
    },
    {
      "department": "props",
      "persona": "道具師",
      "card": "props-master.md",
      "status": "draft",
      "preset": "not-rostered",
      "builders": ["build-item"],
      "objects": ["Item"]
    },
    {
      "department": "knowledge",
      "persona": "劇情統籌",
      "card": "knowledge-editor.md",
      "status": "draft",
      "preset": "not-rostered",
      "builders": ["build-knowledge"],
      "objects": ["Known", "Awareness", "Visibility", "Fact", "Rejection", "Finding", "Knowledge.BeliefState", "Knowledge.BeliefSource", "Knowledge.RevealAudience", "Knowledge.ReaderReveal", "Knowledge.Fact", "Knowledge.BeliefCore", "Knowledge.Belief", "Knowledge.Reveal"]
    },
    {
      "department": "sim",
      "persona": "敘事資料建模師",
      "card": "narrative-modeler.md",
      "status": "draft",
      "preset": "not-rostered",
      "builders": ["build-simulation"],
      "objects": ["Trait", "Skill", "Skill.Level", "Sim.Event", "Sim.EventOption", "Decision", "Desire", "Scale", "Effects", "Effect.Value", "Effect.Chanced", "Effect.World", "Conditions", "Condition.Grant", "Condition.GrantAll", "Condition.GrantAny", "Condition.GrantNot", "Condition.Predicate", "State.Targets"]
    },
    {
      "department": "script-supervisor",
      "persona": "場記",
      "card": "script-supervisor.md",
      "status": "draft",
      "preset": "not-rostered",
      "builders": ["build-tracking"],
      "objects": ["Tracking.Header", "Timeline", "Timeline.Item", "Settings.Log", "Settings.LogEntry"]
    },
    {
      "department": "registry-catalog",
      "persona": "資料總管",
      "card": "catalog-registrar.md",
      "status": "new",
      "preset": "not-rostered",
      "builders": ["build-registry"],
      "objects": ["Catalog.FactionsDocument", "Catalog.CalendarDocument", "Catalog.PlacesDocument", "Catalog.ItemsDocument", "Catalog.SpeciesDocument", "Catalog.TraitsDocument", "Catalog.SkillsDocument", "Catalog.EventsDocument", "Catalog.DecisionsDocument", "Catalog.DesiresDocument", "Catalog.ScalesDocument", "Catalog.IntimacyDocument"]
    }
  ]
}
```

折疊規則（frontier-simplify）：某物件的學科已在既有卡清單內就折疊進既有卡（聲音在分鏡導演「定声音」、語言風格在角色設計師），不開新卡；新卡必須是該部門在工業裡的代表性職稱。新卡上限八張：`casting-director`、`costume-designer`、`intimacy-coordinator`、`showrunner`、`production-designer`、`props-master`、`knowledge-editor`、`narrative-modeler`、`script-supervisor`（含本刀已新增的三張）。
