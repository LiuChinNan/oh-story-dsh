# 資料契約

> 讀者是第一次接觸本專案的開發者與 Agent。這份文件說「書內資料長什麼樣、誰是真相、怎麼驗證」；逐欄位定義在各 kind 的 `*.schema.json`。

## 一、適用範圍

契約管的是**書內產物**：`settings/`、`outline/`、`tracking/`、`.story/` 下的結構化資料。

唯一的 Markdown 產物是**章節正文**（`chapters/` 的散文）。其餘一律 JSON。這條規則由本契約自己宣告（第八節保留舊 Markdown 的只讀相容）；`AGENTS.md` 已不再重複它。

## 二、三種名字

- **結構名**：資料夾與系統檔，固定英文，例如 `settings/`、`_tracking-state.json`。書名資料夾例外，可以是任何語言。
- **章節檔名**：作者面命名，例如 `chapters/第001章_章名.md`。
- **設定檔名**：`settings/`、`outline/`、`tracking/` 下的文件檔名。預設英文，可由 `.story/config.json` 的 `spec_file_names` 切換；讀取端三種都認。

詳細規則見 `story-long-write/references/artifact-layout.md`。

## 三、Envelope 與命名

每份 JSON 文件：

- `schema_version`：整數。
- `kind`：kebab-case 的類別名，例如 `bible-index`、`character`、`volume-outline`。
- `id`：需要身分時才有；單例可省略或為 null。
- 其餘欄位放在 `sections` 或文件自己的段落。

命名規則：

- 持久化欄位：`snake_case`。
- `kind` 值：`kebab-case`。
- JSON Schema 的 `$defs`：`PascalCase`，可帶一個 scope，寫成 `<Scope>.<Local>`（例如 `Character.Profile`、`Faction.Title`）。scope 是擁有該概念的領域或文件 kind，local 是概念本身；同一個概念只有一個全名。
- 新的共享概念只有在「只依賴 kernel、且被二個以上模組使用」時才進 kernel；否則成立具名共享模組（例如 review），不要為了讓 kernel 是 sink 而把東西塞進 kernel。模組歸屬登記在 `scripts/schema-modules.json`（那是 schema 模組歸屬表，不是 DDD 的 bounded context），由 `pnpm check:modules` 檢查每個 `$defs` 恰好一個 owner，`node --test scripts/tests/module-edges.test.mjs` 檢查 kernel 沒有外向邊、模組圖沒有環。
- 通用容器優先：新概念先找最合適的既有通用容器，做成它的一個 attribute；放不下才新增容器。判斷順序是 attribute > 既有 `$defs` 片段 > 新 `$defs` 容器 > 新文件。先問「這是哪個既有物件的責任」，不要先開新類別；要新增容器，必須在決策筆記說明為什麼既有的都放不下。這是寬鬆 OO A/D 的第一原則。
- 拆分但可組合：一個概念一個小片段（`$defs`），文件只做薄組合（`$ref`／`allOf`），不寫巨型 schema。片段索引維護在 `docs/reference/schema-contexts.md`，讓人不必記住全部。
- 一個概念一個詞；同義詞不算命名。
- x-tag 身分：`XTagId` 是 16 位小寫十六進位；跨檔引用用 x-tag id，不用檔名或顯示名。邏輯參照一律是 `Ref` 字串（`<kind>:<id>`，id 不可省略）；只有提案的目標是 `{kind, id}`（`Proposal.Target`，指向整份文件時 id 為 null），它不是 core 的通用型別。
- 實體與詞彙分開：角色、派閥、場景、道具、文件這類實體的 `id` 是 x-tag，另有一個可讀的 `slug` 當檔名與顯示；特質、技能、慾望、親密 profile、事件模板、物種這類詞彙的 `id` 是 slug。欄位名照這個規則：`*_id` 指向實體，`*_slug` 指向詞彙。
- 值為 x-tag 的欄位，鍵名必須是 id 或以 _id 結尾（例如 item_id）；值為 slug 的欄位用 _slug 結尾。這是單向規則：`_id` 也允許存 `Ref`（複合身分，例如 holder_id、subject_id），但存 slug 的欄位不得叫 `_id`。
- 複數欄位（`*_ids`、`*_slugs`、`*_refs`）的元素遵守同一條規則，不因為是陣列就放寬。
- 同一個概念在每份文件要用同一種身分表示。做不到時，用概念限定欄位名（例如 `plot_event_ref`、`history_event_slug`），不要讓同一個名字在不同文件承載不同身分。
- 裸 `id` 只表示「所在物件自己的身分」，不表示指向別的物件。指向別的物件時一律加目標名。
- 序列或流水號身分一律命名 `serial_id`，不用裸 `id`；例如 beat 的 `Beat.serial_id`。引用序列 id 的欄位用 `serial_ids`。
- x-tag 由 `x-tag.js` 的 `mintXTag(keyPath, slug)` 產生：種子是 `<JSON key path>$<slug>`，取 MD5 前 16 位小寫十六進位；撞號時以 `#2`、`#3` 重鑄。同一個 key path 與 slug 永遠得到同一個 id。

歷史例外：`story-sim` 曾用 camelCase 並以 `x-naming-exception` 豁免。現已全部改成 snake_case，`$` 前綴的 Markdown bridge 鍵也改成 `md_*`。目前沒有整份檔的 `x-naming-exception`；只有三條具範圍的 `x-naming-allow`（L004）：`review.module.schema.json` 中 `Candidate`／`Candidate.Accepted`／`Candidate.Rejected`／`Review.Decision` 的 `content`，`snapshot.schema.json` 中 `Snapshot.StateEntry` 的 `value`，以及 `rules.module.schema.json` 中 `Effect.World` 的 `value`，各自寫明範圍與退出條件。

Envelope 例外：`tracking-checkpoint`（`tracking/_tracking-state.json`，schema 檔名是 `tracking-state.schema.json`）是外部主帳契約，root 只有 `schema_version` 與既定鍵，沒有 `kind`；讀寫以 `tracking_commit.js` 的驗證為準。

## 三之一、消費模型：整包 dump 供應 AI writer

**本 repo 的產出與消費單位是「整包 JSON 的鍵集合」**：schema、settings、tracking 檔的產出與 writer dump 的消費都以整包 key: value 為單位，整包中的每個 key 都是 guide word；不另為模型取一套鍵名，投影的 guide word 一律沿用 schema 既有 JSON 路徑或鍵，中文域詞只作描述。

沒有人會指定 json key 來讀：整包 json 的 key: value 直接丟給 AI writer（小說／編劇／AV 場景寫作），不會有程式按欄位名取值後再組 prompt。schema 的兩個消費者因此分開供應：

- key 是 guide word：模型看到 key 就要知道該寫什麼；value 是能直接貼進場景指導的散文指令，實例台詞（`sample_line`）優先於抽象規則。`field-glossary.json` 是 guide word 的單一來源。
- slug 與 catalog 是人類撰稿與驗證的中介，不是模型的輸入：dump 組裝時把 slug／派生量測（如 `speech_gap`）編譯成命名分級與敘述投影，writer 永遠收散文，不收原始數值或 id。
- 衝突判準半徑是同一個 context window：整包 dump 內同名 key 不同義就會誤導模型；命名檢查按此半徑設計。
- validator 驗人與工具；dump 供應 writer。兩者讀同一份 schema，不雙寫。

範例：章快照的語體供應＝`speech_norms`／diction parameters（書級規範）→ 在場角色 `pragmatics`（個人嗓音）→ 該章 edges 的 `Relation.Speech`（配對差異）→ 多人場的 `group_talk`；不在場的關係不進 context。

信仰投影亦走同一條消費路徑：`tracking_query.js context()` 的「信仰與立場」由 `faith-projection.js` 依在場角色與場合過來的三層（common catalog → 同 slug 書級 `settings/religions` → 活狀態 `tracking/religions`）編譯成 guide word 散文；guide word 一律是 schema 的 JSON 路徑或鍵（`Character.Faith.faith_id`、`Character.Faith.virtue`、`Character.Faith.sin`、`Religion.Document.diction`、`Religion.Document.tenets`、`Religion.Document.rites`、`Religion.Document.conditions`、`Religion.Faith.stance`、`Tracking.Religion.stance`、`Tracking.Religion.offices`、`Tracking.Religion.excommunications`、`Tracking.Religion.converted_place_ids`），中文域詞只作描述出現在散文值裡，不當鍵；x-tag、slug、封閉 enum 與 `weight`／`scale` 原始數字只留給 validator，不進 writer 的 context。書端可在 `settings/religions/<slug>.json` 以較短或空的 `tenets`／`rites` 陣列縮減 `observances`，不另設上限。

## 四、Core 與 module 的分工

不分域的共用定義在 `oh-story/core/v1`（來源 `shared/references/data/core.schema.json`）。下面按用途列出常見的 `$defs`，完整清單以該檔為準：

- 身分與引用：`Text`、`Identifier`、`XTagId`、`Slug`、`Ref`、`CharacterRef`、`PartyRef`、`SettingsLogId`。
- 共用段落與標記：`Notes`、`Awareness`、`Visibility`、`Logline`、`Question`、`Finding`、`Rejection`、`Fact`、`Known`、`Dramatic`、`Abilities`、`Attribute.Score`。
- 時間與日期：`IsoDate`、`StoryDate`、`Period`、`TimeSpan`、`Month`、`MonthDay`。
- 目錄信封：`Catalog.Envelope`、`Catalog.SchemaVersion`（各領域自己的目錄文件型別在該領域的 module schema）。
- 數值界線只有一份：core 的具名純量（`Age`、`ChapterNumber`、`ChapterMark`、`Percent`、`Severity`、`Attitude`、`HeightCm`、`BodyCm`、`Month`、`MonthDay`、`Attribute.Score`）。schema 用 `$ref` 指向它，不重寫 `minimum`／`maximum`。

帶領域 scope 的型別不在 core，在擁有它的 module schema（源頭都在 `shared/references/data/`，由 `shared/manifest.json` 分發給登記過的 skill 副本）。逐檔實際內容：

- `character.module.schema.json`：`Character.*`（`Character.Profile`、`Character.State`、`Character.Delta`、`Character.Sexual`、`Character.Wish`、`Character.Pragmatics`（個人嗓音層：tenor、deixis、register、target_voice 等，是說話方式的個人基準）等），以及 `Character.Body` 的靜態體表檢查表：`Character.Hair`、`Character.Eyes`、`Character.Face`、`Character.Build`、`Character.Breasts`、`Character.BreastDetail`、`Character.NippleDetail`、`Character.AreolaDetail`、`Character.PelvicRegion`、`Character.LabiaMajora`、`Character.LabiaMinora`、`Character.ClitorisDetail`、`Character.AnusDetail` 與共用詞彙 `Character.Pigment`、`Character.Symmetry`、`Character.SizeGrade`；`Character.Body` 不再有 `voice`，共用語域歸 `Character.Voice`。加上下屬目錄用的 `*Entry` 片段（`AversionEntry`、`ClaimEntry`、`ConditionEntry`、`FactionRoleEntry`、`FetishEntry`、`JobEntry`、`PlaceEntry`、`RegionEntry`、`SkillEntry`、`StudentEntry`）。
- `social.module.schema.json`：`Faction`、`Faction.Role`、`Faction.State`、`Faction.StanceValue`、`Norm`、`Relation.Document`、`Relation.Edge`、`Relation.Intimacy`、`Relation.Kind`、`Relation.Politics`（一段關係兩端的長期立場與好感）、`Relation.Speech`（一對說話方式的指南：from_voice／to_voice／turn，只寫與個人嗓音不同處）、`Speech.Voice`（politeness、self_name、calls_other、tell、aftercare、sample_line）、`Speech.Turn`（at_chapter、how：語體改口事件）、`Culture`（書級文化：language、dictions）、`Diction`（文化下的一種說話方式規範）、`Diction.Parameters`（address_default、politeness_default、title_gap_keigo、group_bend、when_breaks、intimacy_relief_at、intimacy_endearment_at 等）、`Culture.Document`、`Diction.Document`（settings/cultures、settings/dictions 的單檔文件）、`Title.Domain`、`Title.Register`、`Title`（職稱／虛構／宗教的 x-tag 實體，帶全域有序 `tier`、`default_register` 與 `permits_endearment`；方向是別人對持有者，一人多頭銜取最高 tier）、`Title.Document`（settings/titles 的單檔正本，`settings-title`）、`Catalog.FactionsDocument`、`Faith.StanceValue`、`Faith.Devotion`、`Faith.Weight`、`Faith.Scale`、`Faith.Entry`、`Character.Faith`（角色信仰 profile：faith_id、命名分級 devotion、virtue／sin 加權條目；有效加權由投影推導不儲存）、`Religion.Faith`、`Religion.Diction`、`Religion.Stance`（信仰序對到封閉立場）、`Religion.Document`（settings/religions 單檔段落）、`Tracking.Religion`（tracking/religions 活狀態段落）、`Catalog.ReligionsDocument`。
- `world.module.schema.json`：`Place`、`Item`、`Species`、`Terrain`、`Senses`、`Calendar.Event`、`Month.Window`、`World.Fact`、`World.State`，以及四份世界目錄（`Catalog.SpeciesDocument`、`Catalog.ItemsDocument`、`Catalog.PlacesDocument`、`Catalog.CalendarDocument`）。
- `narrative.module.schema.json`：`Volume.Plan`、`Volume.Slot`、`Chapter.Ref`、`Chapter.Recent`、`Beat`、`Beat.Intent`、`Beat.Intimacy`（這一拍的成人向節拍：計畫欄位加 adult-terms 術語 id）、`Beat.Dramaturgy`（這一拍的戲劇動作與是否反轉）、`Beat.Rejection`、`Beat.RevealMove`、`Beat.Perspective`（這一拍的視角與揭示安排）、`Promise.Thread`、`Thread`、`Trigger`。
- `rules.module.schema.json`：`Condition.Grant`、`Condition.GrantAll`、`Condition.GrantAny`、`Condition.GrantNot`、`Condition.Predicate`、`Conditions`、`Effect.Chanced`、`Effect.Value`、`Effect.World`、`Effects`、`State.Targets`。
- `simulation.module.schema.json`：`Trait`、`Skill`、`Skill.Level`、`Desire`、`Decision`、`Scale`、`Sim.Event`、`Sim.EventOption`，加上六份詞彙目錄（`Catalog.TraitsDocument`、`Catalog.SkillsDocument`、`Catalog.DesiresDocument`、`Catalog.DecisionsDocument`、`Catalog.ScalesDocument`、`Catalog.EventsDocument`）。
- `intimacy.module.schema.json`：`Intimacy.Axis`、`Intimacy.Consent`、`Intimacy.Layers`、`Intimacy.PlanCore`（計畫層的共同片段，`Intimacy.Plan` 與 narrative 層的 Beat.Intimacy 都引用它）、`Intimacy.Plan`、`Intimacy.Profile`、`Intimacy.Record`、`Catalog.IntimacyDocument`。
- `tracking.module.schema.json`：`Tracking.Header`、`Settings.Log`、`Settings.LogEntry`、`Timeline`、`Timeline.Item`。
- `review.module.schema.json`：`Candidate`、`Candidate.Accepted`、`Candidate.Rejected`、`RawInput`、`Timestamp`、`ReverseSettings.Draft`、`ReverseSettings.Entry`、`Review`、`Review.Decision`、`Review.Document`。
- `registry.module.schema.json`：只有 `Catalog.Document`，所有目錄文件的基類。

哪個 `$defs` 由哪個 module 擁有，只由 `scripts/schema-modules.json` 決定；`pnpm check:modules` 檢查每個定義恰好一個 owner、模組圖沒有環（見第三節與 `docs/reference/schema-contexts.md`）。書內 kind 檔（例如 `world`、`character`、`sequence`、`snapshot`）在擁有它的 skill 的 `references/data/` 裡，只描述該文件的段落，並用 `$ref` 指向上面這些 module 與 core。跨 skill 共用的 kind 檔（`chapter-cuts`）登記在 `shared/manifest.json`，正本在 `shared/references/data/`，副本由 shared 分發。

`shared/references/data/` 還有三份不屬於任何 module 的共用檔，同樣登記在 `shared/manifest.json`，副本由 `pnpm assets:check:shared` 驗證一致。前兩份只有片段、沒有 root；第三份是一份書內文件的正本。

- `oh-story/knowledge/v1`（`shared/references/data/knowledge.schema.json`）：知識層的共用片段（`Knowledge.Fact`、`Knowledge.Belief`、`Knowledge.BeliefCore`、`Knowledge.BeliefState`、`Knowledge.BeliefSource`、`Knowledge.Reveal`、`Knowledge.ReaderReveal`、`Knowledge.RevealAudience`），由 `tracking-fact` 與 `tracking-knowledge` 用 `$ref` 取用；該檔自己不是一份書內文件。
- `oh-story/skill-io/v1`（`shared/references/data/skill-io.schema.json`）：所有 `<skill>-input`／`<skill>-output` 薄文件共用的封套片段（`InputCommon`、`OutputCommon`），各薄文件用 `allOf` 指向它；`schema_version`、`kind` 與 `required` 仍留在各薄文件的 top-level，工具才能逐檔看到 kind。
- `oh-story/chapter-cuts/v1`（`shared/references/data/chapter-cuts.schema.json`）：切點表這份書內文件的正本，root 只有 `schema_version`、`kind`、`id`、`revision`、`cuts`，每一列的型別是該檔的 `ChapterCut`；副本登記給 story-bible、story-long-write、story-proposal 三個 skill。

另有兩份由擁有該 kind 的 skill 分發的領域 schema：

- `oh-story/tracking/v1`（`skills/story-proposal/references/data/tracking.schema.json`）：`Tracking.ForeshadowEntry`、`Tracking.TimelineEntry`。
- `oh-story/bible/v1`（`skills/story-bible/references/data/bible.schema.json`）：`Bible.BibleEntry`、`Bible.Counts`。

Kind schema 以外部 `$ref` 重用它們，不各自複製。驗證器 `json-schema.js` 支援以 `$id` 註冊的跨檔 `$ref`。

## 五、Kind 家族

本節是家族的概念圖，不是清單：逐檔完整的 kind 與其 schema 位置由 `pnpm docs:kinds` 產生在 `docs/reference/kinds.md`，那裡才是權威；本節只說明家族的邊界與判斷線索。

- 設定：`character`、`faction`、`religion`、`world`、`premise`、`synopsis`、`prose-style`、`relationship-map`、`visual-setting`、`image-prompt-set`。
- 索引：`setting-index`。
- 大綱：`book-outline`、`volume-outline`、`sequence`、`chapter-cuts`、`storyboard`、`scene-plan`。
- 追蹤：`tracking-checkpoint`（外部主帳 `_tracking-state.json`）、`tracking-context`、`tracking-foreshadow`、`tracking-record`、`tracking-character`、`tracking-event`、`tracking-fact`（真相層：命題、真假、關於誰、讀者揭露）、`tracking-knowledge`（認知邊：持有者指向事實）、`tracking-secret`、`tracking-promise`、`tracking-relation`、`tracking-character-state`、`tracking-open-thread`、`tracking-religion`（宗教活狀態：信仰清單、序對立場、改宗地點、教職與逐出教門）。
- 編年史：`topic-chronicle`（每個分類詞一份）、`chronicle`（年月日生效簿）、`chronicle-projection`（日期範圍投影）。
- 書級狀態：`book-config`、`candidate`、`settings-log`、`proposal`、`snapshot`。
- Skill I/O：每個 `story*` skill 的 `<skill>-input` 與 `<skill>-output`。

每份 schema 在擁有它的 skill 的 `references/data/`；共用 schema 由 `shared/` 分發。

追蹤 address 文件的 `sections.status` 是刻意多型：欄位名相同，enum 由 `kind` 決定（事件、未結事項、承諾、秘密各有生命週期）。通用程式可以統一讀取，讀者只需看該 kind 的 schema。

## 六、候選、接受與否決

每個 kind 的每個段落都可以走：

1. candidate：AI 只寫提案。
2. accept：全部接受或部分接受。
3. reject：附理由，候選永久保留。
4. accepted_pool：已接受值，不是第二個儲存體，而是帳本的投影。

提案存在 `.story/proposals/{pending,accepted,rejected}/`。同一 target 加同一內容指紋不得重提。被否決的提案會在下次生成前注入提示詞。

這不只適用於修改既有文件：任何由 AI 草擬、會被 git 永久化的書內產物（JSON、正文 Markdown、設定與大綱草稿）都先以 proposal 存在，作者 accept 後才寫成正式檔；沒有直接落盤的例外。

審核帳本（`Review.Document`）是獨立主帳，存在 `.story/reviews/<kind>/<id>.json`。設定文件以 `review_id: review:<id>` 指向它，不內嵌整本帳。`Snapshot` 在卷邊界把帳本片段內嵌成一條 `Review` 唯讀副本；副本不是寫入權威，寫入仍只發生在主帳。

審核帳本是一個獨立的 `Review.Document`：`raw_inputs`、`candidates`、`decisions`。`raw_inputs` 存作者原話（逐字、只追加），候選以 `from_raw_input_ids` 指回它。`decisions` 是以候選 slug 為鍵的映射，值是 `Decision`：`outcome`（accept／reject）、`decided_at`、`target`、`content` 快照、`seq`，否決另有 `reason`。一個候選最多一個決定，是因為鍵在映射裡必然唯一，不是因為有人記得跑檢查；`accepted` 與 `rejected` 是 `decisions` 的視圖，不落盤，`accepted_pool` 再從視圖投影。AI 的唯一寫入點是 `review.js append`／`decide`，已接受的內容只有作者能編輯或撤回。設定文件只存 `review_id`，不內嵌整本帳。條目結構、id 唯一規則與整帳驗證只實作一次，在 `shared/scripts/review-ledger.js`；`review.js` 與 `tracking_commit propose` 都是它的呼叫端，不各自帶一套。

tracking 也走同一條路：`tracking_commit propose` 把一筆章節交易拆成「一個 chapter header ＋ 每實體一個片段」，header 不進 Review（由指令輸出交回呼叫端，留給 `apply` 重建共用封套），每個實體片段成為那個實體自己帳本裡的一筆候選。這類帳本的 kind 是 `tracking-character`、`tracking-faction`、`tracking-world`、`tracking-religion`，subject 是 `tracking-<part>:<x-tag>`，檔名就是快照鍵那個 x-tag（交易裡的快照鍵已經是 x-tag，不再解析顯示名）。transaction id 未指定時是 `<chapter>-r<state_revision>`，指定時由呼叫端給；候選 id 是 `<transaction_id>-<part>-<x-tag>`，三段都是 Slug。候選的 `content` 是 `{transaction_id, part, name, snapshot}`；`volume` 只在書面能算出卷號時才帶，算不出就省略，不猜（主帳只有卷名與卷首章）。同一 transaction id 重複提會被整筆拒絕，任何帳本都不動。作者逐個 accept／reject 後，`apply` 把被接受的片段加 header 重組交易並提交主帳；`propose` 本身不寫 tracking 的任何檔案。

## 七、成人向模板

- 書級：`premise.adult_profile`，含 `content_rating`、`audience`、`warnings`、`consent_model`，以及唯一的門檻 `adult_only`。語言沿用書的 `spec_language`，不另存一份。
- 角色：`character.sexual`，沒有 `adult_only` 旗標，也不在角色層重複年齡門檻；成年邊界由書級 `adult_profile.adult_only` 宣告一次。`sexual` 段落含 `sensitivity`、`cues`、`intimacy_profile_slug`、`notes`，身體在 `body`，全書共用的硬界線記在 `adult_profile.limits`；敏感度與線索每項都記 `awareness`；誰知道是 n-m，記在 `tracking-knowledge`／`tracking-secret`，`fact_id` 用 `sensitivity:<x-tag>/<id>` 或 `cue:<x-tag>/<id>` 定址（第二段是那一项的 Slug id，例 `sensitivity:0123456789abcdef/neck`；鑄址函式是 `skills/story-bible/scripts/adult.js` 的 `factAddress(kind, xTag, id)`）；跨檔引用一律用 x-tag id，不用檔名或顯示名，逐章經驗記在 `tracking/personal` 的 `history`；`fetish` 走 `dynamic_traits` 的 `fetish` kind。
- 世界：成人向的設定是 `world` 的四段，沒有一個叫 `adult` 的容器：`world.legality`（`World.AdultLegality`：裸露、公開性行為、性交易的合法程度）、`world.norms`、`world.places`（`World.AdultPlace`）、`world.institutions`（`World.AdultInstitution`）。`World.AdultLegality` 沒有同意年齡欄位，所以同意年齡不由世界設定調低，工具固定以 18 歲為硬門檻（`story-long-write/scripts/story-sim.js` 的 `ADULT_MINIMUM_AGE`）。派閥與世界共用 `Norm`，它的 `scope`（global／faction）自己說明適用範圍，`enforced_by` 記執行者，`maturity`（general／adult）讓成人規範可被過濾，不再由所在文件推斷。
- 術語：不另建 kind；成人術語是 story-sim trait catalog 的一員，`group` 以 `adult:` 開頭，`name` 是日文顯示名，`id` 是穩定英文鍵。
- 節拍與場景：術語與感官記在正本（`sequence`）的 `beats[].intimacy.term_id`／`beats[].intimacy.sensation`；成人向的計畫層提示在 `Sequence.Scene.intimate_plan`，不與記錄混用。這一章誰出場只有切點表（`chapter-cuts`）那一列的 `cast` 一份，不另存第二份名單。記錄層 `Intimacy.Record`（同意、高潮（`orgasm`）、事後照護與警告）仍是 intimacy module 的片段，但它原本挂在章卡上；章卡已移除（計畫見 `.agents/notes/implemented/architecture/2026-12-19-chapter-card-migration.md`），現在是 tracking 章記錄（`tracking-record.schema.json`）的 `intimate` attribute，不另開文件。

可見性分兩級：每個 trait 都有一個粗粒度的 `visibility`（public／secret）；只有重要事實才進 `tracking-knowledge` 的 belief 邊與 `tracking-secret` 的事實引用（`tracking-secret` 不再存持有者名單，`holder_ids`／`hidden_from_ids` 由 belief 邊取代）。不要再加行內的 `visible_to` 或 `secret_traits` 陣列，那會是第三份表示。

硬門檻只有一層：書級 `adult_profile.adult_only: true`。所有涉及親密的角色都是成年虛構角色；角色層與場景層不再重複年齡檢查，也不產生 `adult-minor`／`adult-age-mismatch`。

場景層不設 gate：成人門檻只在書級 `adult_profile.adult_only` 宣告（2026-12-18 製作人裁定）。

逐欄位說明與所有 enum 見 `docs/reference/adult-template.md`（由 `scripts/build-adult-template-doc.mjs` 從 schema 產生，`pnpm docs:adult:check` 防漂移）。

設計理由與完整模板見 `.agents/notes/implemented/architecture/2026-12-13-r18-japanese-novel-template.md`（該決定已實作，筆記在 `implemented/`）。

## 七之一、移植與 Story Sim 規格

- 來源、vendor 參考與 TDD 清單見 `.agents/notes/implemented/architecture/2026-12-10-story-sim-port.md`。
- 輕量原則：CK3 只作鍵名參考，不引入遊戲資料庫，不做回合模擬或勝負判定；數值只影響提示與排序。
- 安全邊界：涉及親密的角色一律成年；成年邊界只在書級 `adult_profile.adult_only` 宣告一次，不在角色層或場景層重複硬擋。

Vendor 路徑與每 session 授權見 `docs/OPERATIONS.md`，不在本契約重複。

## 八、舊名相容

- 讀取時接受舊 Markdown 與舊鍵名；寫入只寫 JSON 與新鍵名。
- 舊名到新名的對照有兩份，各管一層，不互相重疊：書內 Markdown 時代的段落與欄位名在 `shared/references/data/migration-map.json`（`outline_migrate.js`、`tracking_migrate.js`、`migration_audit.js`、`knowledge_migrate.js` 都讀它）；story-sim 自己的 27 條 camelCase 鍵在 `skills/story-long-write/scripts/migration.js` 的 `LEGACY_FIELD_NAMES`，只由 `story-sim.js migrate-keys` 使用。兩份的唯一交集是 `schemaVersion` → `schema_version`。
- `.md` 原檔是只讀遺產，遷移工具不刪除它們。

## 九、共用資產

- 單一來源：`packages/knowledge/oh-story/shared/`。
- Consumer 登記在 `shared/manifest.json`。
- `pnpm assets:check:shared` 驗證每份副本一致，並抓出未登記的孤兒副本。
- 不把共用腳本複製給沒有使用的 skill。

## 十、Skill 輸入與輸出契約

每個 `story*` skill 都有 `references/data/<skill>-input.schema.json` 與 `<skill>-output.schema.json`，並在 `SKILL.md` 的受管區塊宣告同一套流程：

1. 把作者需求整理成 input JSON。
2. 缺欄位、型別錯或值不在 enum 時逐項詢問，不猜。
3. 用 `json-schema.js` 驗證；不通過就停。
4. 只輸出 output JSON；缺資訊時 `run_status: needs_input` 並列 `questions`。
5. 會改到書的結果（正文或任何 state）先寫成 `story-proposal`，`output.proposal_id` 指向它，`run_status: pending_accept`；作者 accept 後才套用。
6. 是否改到書由 skill 目錄下的 `scripts/classify-change.mjs` 判定，不靠逐字閱讀。

`classify-change.mjs` 是純函式，輸出固定排序的 `{ schema, mutates, proposal_required, categories, reasons }`。

## 十一、Schema 工具與圖

- `node scripts/check-oh-story-schemas.mjs [--base <rev>] [--report] packages/knowledge/oh-story`：L001–L009。L008 要求每個 property 都有 `description`；L009 由完整鍵路徑 glossary 的 `layer` 驅動，對本次 diff 觸及的路徑擋住 guide word 被加上 `required`、`const`／`pattern`／`min*`／`max*` 或封閉的純 guide 物件；guide word 可宣告經審查的 `enum`（2026-12-26 製作人裁定移除 enum 禁令）。`--report` 唯讀列出全樹既有位點與詞彙層級提示，不擋 CI。
- `field-glossary.json`（`schemaVersion: 3`）：已審查 guide word 的單一來源，鍵是完整 JSON 鍵路徑（`$id#/<json-pointer>`），每筆記 `layer`、`domain`、`persona`、`realism`、`zh` 與選填 `examples`，條目依身分 → 戲劇 → R-18 → CK3 形狀排序。`domain` 是七個 context 加 `protocol`，`persona` 是 `persona-map.md` 的十五個工業職稱（`identity` 與協定信封為 `null`），`realism` 是九種現實約束（身分、物理時序、社會權力、不對稱資訊、身體與同意、戲劇因果、模擬傾向、可追溯、協定）；每種的 `what`／`why` 收在頂層 `realism_taxonomy`，不逐鍵重複散文。`node scripts/guide-word-atlas.mjs --check` 擋住任何手改漂移，`--write` 從 `schema-modules.json`＋`persona-map.md`＋`layer` 重算。`annotate-oh-story-schemas.mjs` 依完整路徑把 `zh` 寫進 schema 的 `description`，不注入 enum；`examples` 是給 AI writer 的詞彙範例，不是封閉值域。
- `node scripts/annotate-oh-story-schemas.mjs --check`：缺完整路徑條目、缺說明或不是中文就退出 1。
- `node scripts/build-api-diagrams.mjs`：從 schema 產生 `docs/api/index.html` 的 UML 類別圖；`pnpm docs:api:check` 防漂移。

## 十二、驗證

```bash
node scripts/check-oh-story-schemas.mjs packages/knowledge/oh-story   # schema 命名與形狀
node scripts/annotate-oh-story-schemas.mjs --check                    # 每個完整路徑都有已審查中文說明
pnpm test:json-schema                                                 # 零依賴驗證器
pnpm test:schemas                                                    # schema lint 測試
pnpm test:classify                                                   # 變更分類器
pnpm docs:api:check                                                  # API 圖是否過時
node packages/knowledge/oh-story/skills/story-long-write/scripts/migration_audit.js --book <書目錄>
pnpm verify                                                          # 全部門檻
```

`migration_audit` 會列出：沒有 JSON 兄弟的 Markdown（`missing`）、JSON 已在但段落結構是空的（`unstructured`）、必要段落未填的文件（`unresolved`）、各 kind 沒人填的選填段落（`optional`），以及每個 kind 的 body 餘量與它的交代理由（沒交代時理由寫 `UNACCOUNTED`），最後印一行 summary。`missing`、`unstructured`、`unresolved`、`body_unaccounted` 任一大於 0 就退出 1。

## 五之一、知識層：真相、角色認知、讀者展示

知識層只有三個責任，程式與 schema 都照這個分：

- 真相：`tracking-fact`（`oh-story/tracking-fact/v1`）一條事實一份文件。`fact_id` 是穩定身分，`statement` 是命題，`truth` 是 `true`／`false`／`unknown`，`subject_id` 說事實關於誰（`character:`、`faction:`、`place:`），`secret` 標刻意藏著，`reader` 只存讀者這一層的展示（`reveal_state`、`reveal_chapter`、`method`）。
- 角色認知：`tracking-knowledge` 的 belief 邊，主鍵是 `(holder_id, fact_id)`。它帶 `belief_state`（`unaware`、`suspects`、`partial`、`believes_true`、`believes_false`、`knows`）、`learned_from`、`learned_at`、`confidence`、`evidence_refs`。它指向事實，不複製事實；沒有邊就是 `unaware`。
- 投影：`reveal` 不是儲存。`author` 恆為真相（作者永遠看得到），`character` 由 belief 邊是否存在與其狀態決定，`reader` 只取自事實。讀者是全局受眾，所以 `reader` 只有一份，不隨持有者複製。

刻意不存：讀者實際相信什麼。作者能維護的是展示、隱藏與更正；相不相信是文字的效果。

相鄰層的分工：`tracking-event.participants` 是事件在場的人，`known_by` 才是知道的人，報告不把前者當後者。`Sequence.Scene` 的 `viewpoint_id`、`shows_fact_ids`、`withholds_fact_ids` 是講述的計畫；`sequence_view.js` 把它與事實、belief 對帳，落差可以轉成提案，走 accept／reject，已決定的落差不再重提。

舊格式的一次性遷移：`knowledge_migrate.js` 讀已刪除的 secret 持有者名單、`personal.secrets`、`holding_knowledge`、`world.reveal`、世界觀事實的 `reveal_status`／`reveal_chapter`、時間線事件的 `reader` 與舊快照的 `Character.HoldingSecret`，建出事實與 belief 邊，並更新 checkpoint manifest。遷移規則見 `.agents/notes/implemented/architecture/2026-12-19-tracking-secret-holder-migration.md`。

完整 kind 清單與 schema 位置見 `docs/reference/kinds.md`（由 `scripts/build-kind-inventory.mjs` 產生，`pnpm docs:kinds:check` 防漂移）。

追蹤補充層：`tracking/personal/<x-tag>.json` 是 story-sim 的 `Character.State`（角色個人狀態），一個角色一份。它可隨章節交易以 `personal_snapshots`（鍵為角色 x-tag）一起提案、投影並登記 checkpoint manifest，由 `tracking_commit.js` 唯一寫入；也可經 `tracking_commit.js personal propose`／`apply` 單獨更新。它只單向讀 `_tracking-state.json` 的名冊（`character_snapshots`、`active_character_names`），不回寫主帳；目錄模式的名冊缺角色只報 warning，不改檔案。story-sim 的 catalog（特質、技能、事件、派閥、信仰、場景等）是 skill 資產資料，不是書內產物。
