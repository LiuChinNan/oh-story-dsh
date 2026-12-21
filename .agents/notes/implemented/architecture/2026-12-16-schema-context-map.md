# Agent Note: Schema context map

Status: Implemented

## Problem

`packages/knowledge/oh-story/shared/references/data/core.schema.json` 在審查當時集中 153 個 `$defs`（2026-12-17 現況為 144 個），同一份檔案同時承擔小說設定、CK3 式模擬、成人向場景與舊 Markdown 橋接。實際症狀：

- `pnpm audit:naming` 報 89 組同名不同形，`id` 有 8 種形狀、`status` 6 種、`schema_version` 5 種。
- 邏輯目標有兩種序列化：`Target {kind,id}` 與 `Ref "<kind>:<id>"`；`Ref` 在 skill schemas 被引用 78 次，`Target` 在 core 只有 2 次。
- 21 個 input schema 中 18 個、21 個 output 中 18 個在正規化 `$id`／`title`／`kind` 後完全相同。
- `Markdown.*` 十一類只服務 `story-*` 的匯入與一次性 `.md` 轉 `.json` 遷移腳本，卻住在所有 consumer 共用的 core。

## Proposal

先把分群變成可執行的事實，再談拆檔：

1. `scripts/schema-modules.json` 登記九個 module（kernel、document、character、social、world、simulation、intimacy、production、review），每個 `$defs` 恰好一個 owner。
2. `scripts/tests/module-ownership.test.mjs`（`pnpm check:modules`）驗證四件事：所有 `$defs` 都有 owner、沒有重複 owner、沒有已不存在的 stale owner、各 module 計數合計等於 `$defs` 總數。
3. 這份 map 是 proposed 的架構假設，不是 runtime 資料；未被任何 skill 讀取，也不改動任何既有 schema。

2026-12-16 對帳：`context` 已正名 `module`（`2be69e4`），檔案是 `scripts/schema-modules.json`，指令是 `pnpm check:modules`；依賴圖由 `scripts/tests/module-edges.test.mjs` 檢查。舊稿寫的 `schema-contexts.json`、`check:contexts`、九個 context 與 142 個 owner 都是改名前的說法。`catalog` context 已解散，`review` module 已新增；現況是 144 個 `$defs` 全部有 owner。

2026-12-17：`production` 拆成 `narrative`（卷／章／分鏡／Thread）與 `tracking`（Tracking.Header、Timeline、Settings.Log、Domain.Document）；`Candidate.Document`、`ReverseSettings.*` 併入 `review`；`Chapter.Time` 下沉 `kernel`；`world` 的編年史型別移到 `tracking`。現在是 10 個 module，每個 module 恰好一個 context，`context_notes` 為空。

同日刪除三個死類型：`Story.Document`、`Manuscript.Document`、`Domain.Document`。core 從 147 降到 144 個 `$defs`；`registry` module（原 `document`）只剩 `Catalog.Document`，`tracking` module 不再有 `Domain.Document`。`document` 已改名 `registry`，因為它是一個 union 註冊表，不是 domain。同日把 `Effects`、`Conditions` 等規則文法從 simulation 與 kernel 抽出成 `rules` module，歸 `shared` context；`character -> simulation` 因此消失，改成 `character -> rules`。`Json.Document` 也刪除了：量測顯示它沒有 schema 或程式引用，只剩定義本身。

2026-12-19 覆核（本節的計數是當時快照，現在的權威是 `scripts/schema-modules.json`）：module 是十一個（kernel、registry、character、social、world、rules、simulation、intimacy、narrative、tracking、review），不是上文的九個或十個；`core.schema.json` 只剩不分域的共用型別與具名純量，帶 scope 的型別全在十份 `*.module.schema.json`，逐檔清單見 `docs/DATA-CONTRACT.md` 第四節。`pnpm check:modules`（12 項）已隨 `scripts/tests/` 進入 `pnpm verify` 的 `test:scripts`。本輪另加 `scripts/tests/data-contract-type-ownership.test.mjs`：文件點名的型別必須由它自己寫明的 schema 檔定義，把 `Species` 或 `Beat.Rejection` 寫回 core 會直接失敗。本笔记其餘尚未實作的提議（BookTime、共用的 Delta 契約）仍屬 proposed，沒有因為這次覆核而變更結論。

通過之後的第二步才是搬遷。2026-12-16 的結論：`Markdown.*` 直接移除，不另立 `$id`，因為 `scripts/formal/md-json-node.schema.json` 已經是受測試的轉換權威，另存一份只會製造第二個權威。`Intimacy.*` 留在 core：它是 `Character.Profile` 這個所有 consumer 都會收到的 aspect 語彙，搬出去只會迫使每個 skill 多帶一個檔案。

分群的單位是語彙，不是 aggregate root。CK3 的 trait／skill／event 與 R-18 的 intimacy 都是掛在宿主上的 aspect：`Trait`、`Skill`、`Sim.Event`、`Intimacy.Profile` 是 catalog 裡的定義（有身分，是 reference entity），`Character.StaticTrait`、`SkillEntry`、`Intimacy.State`、`ChapterCard.IntimateScene` 是被組合進 `Character.Profile`、`Character.State` 或 Cut 的值（沒有獨立生命週期）。因此 `simulation` 與 `intimacy` 是 aspect 語彙的 owner，不是 root aggregate；`Faction.grants_traits` 是 trait 的來源，套用後的副本仍在角色身上。真正的缺口是 `Cut`：目前只有章卡層的 `ChapterCard.IntimateScene`，沒有可被 R-18 aspect 附著的 Cut entity。

追蹤是同一個模式的重複：`Tracking<Subject>` = Header（revision、through_chapter）＋ State（可重建的快照）＋ Delta（append-only）。角色側已有 `Character.State`、`Init`、`Delta`、`DeltaLog` 與 `profile_revision`；設定側是 `Settings.LogEntry`＋`Timeline`＋`Domain.Document`，兩邊欄位不同（`state_action`、`chapter` 對 `why`、`effect`、`source`、`date`）。AEL 的 `state_is_a_rebuildable_projection` 已宣告共同不變量，語彙卻沒有共用。建議共用 Delta 契約與 Header，State 的 payload 留在各 subject；`Fiction` 不是單一 subject，而是 World、Faction、Place、Item 等 `Ref` 的集合。`Snapshot-Vol%d-World/Character/Faction` 就是某個 subject 在卷邊界的 State。

跨 context 的 `$ref` 邊數（2026-12-16，只算 core）：kernel 是唯一的 sink。`document` 只透過 `Story.Document` 這個 union 指向 character、catalog、production、world，所以它是 composition root，不是一個模組。第一次計算出現 `document → catalog → world → document` 的環，原因是 `Json.Document` 被歸在 document，而 world 的 `Domain.Document` 引用它；把 `Json.Document` 重新歸到 kernel（它是不限形狀的 JSON 值）之後環消失。另一個發現：`catalog` 是 hub，依賴 intimacy、simulation、social 與 world；`Catalog.XDocument` 其實是各 domain 的集合文件，已分回 owning domain 持有；`Catalog.Document` union 歸 `document`（composition root），`Catalog.Envelope` 與 `Catalog.SchemaVersion` 歸 kernel，`catalog` context 已解散。`character → production`（`Character.State → Chapter.Time`）則表示時間型別應該下沉到 kernel。

Tracking 的無損對照（2026-12-16）：`Character.Delta` 有 `chapter`、`character_slug`、`state_action`、`entry`、`entry_slug`、`reason`、`kind`；`Settings.LogEntry` 有 `id`、`date`、`why`、`effect`、`source`。目前可無損共用的只有 subject 參照與理由。時間基準不同（章號對 ISO 日期）、Delta 沒有 source、LogEntry 沒有 action，所以通用 Delta 還不成立；先共用 Header 與 SubjectRef，並定義 BookTime（chapter 與 date 的對應）之後才有下一步。

BookTime（2026-12-16）：現有時間型別是兩個座標系。`ChapterNumber` 與 `Chapter.Time` 描述寫作順序，`Chapter.Time.story_time` 只是自由字串；`IsoDate` 與 `Timeline.Date` 描述故事曆日。`Character.Delta` 只有 chapter，`Settings.LogEntry` 只有 date。要共用 Delta 必須先有 chapter ↔ date 的正典對照，但目前沒有這個索引，`Timeline` 只是 settings log 依日期排序的投影。現在新增 `BookTime` 會是沒有 consumer 的預防性抽象，因此暫不新增；下一個決定是這本書是否需要一份正典時間線（章號對曆日），或允許兩個座標系各自獨立。

成人向不是一個 context，而是四層：書是政策（`Premise.AdultProfile` 的 `content_rating`、`audience`、`warnings`、`limits`、`consent_model`）；世界是法律（`World.AdultLegality`、`AdultPlace`、`AdultInstitution`）；場景是實例（`ChapterCard.IntimateRecord` 的 `consent`、`orgasm`、`aftercare`、`narrative_function`、`warnings`）；角色是傾向（`Intimacy.*`、`Character.Sexual`、`SenseEntry`、`CueEntry`、`ComposureStates`、`FetishEntry`、`AversionEntry`、`Relation.Intimacy`）。年齡硬擋在程式（`adult.js`、`story-sim`、`bible.js`），`Adult.Gate` 只是常數標記。權威是交集而不是單一層：讀者必須同時檢查書的政策、場景的同意、角色的傾向與世界的法律。

Fiction 的追蹤已經有形狀，不需要新 aggregate：Fiction × State = `Snapshot`（subject 加帶型別的條目）；Fiction × Delta = `Settings.LogEntry`（所在檔案就是 subject）加 `Timeline` 投影。Character × State = `Character.State`；Character × Delta = `Character.DeltaLog`。缺的是兩者之間的投影：`projectCharacterSnapshot` 把 Character.State 的段落映射成 `Snapshot.StateEntry`，`class_name` 必須是 core `$defs` 的真名。這是讀模型，不是新的寫入權威。

所有權矩陣（2026-12-16，一章的文件群）：同一個內容欄位只能有一個 owner。

- `Chapter`（正文）擁有正文文字與章號（檔案身分）。
- `ChapterCard` 擁有 cast、beats 內容、emotion、word_range、成人記錄（`IntimateRecord`）、storyboard 的 id 與 revision、foreshadow、必發情節、停筆點與鉤子。
- `Storyboard` 擁有場的 `place_id`、`present_ids`、`viewpoint_id`、`purpose`，鏡的 `looking_at`、`moving`、`hidden`、`sound`、`cut_to`，以及 `edit` 的 `scene_links`、`ends_at`。
- `Sequence`（含原本的 Cut）擁有 `event_id`、`parts`、`chapter_budget`、`word_budget`、`chapter_ids`，以及每個場景格的 `chapter`、`order`、`summary`、`beat_ids`（只引用）、`scene_id`（只引用）、`time_span`、`snapshot_query`、`intimate_plan`、`rejection`。
- 互斥（同層）：Sequence 不存 consent、orgasm、aftercare、cast、shots 或正文；Storyboard 不存 beats、consent、time_span 或 snapshot_query；ChapterCard 不存 shots、time_span 或 snapshot_query。
- 跨層投影（2026-12-16 定案）：Storyboard 是來源，擁有原始事實。Sequence 的場景格與 ChapterCard 是投影，可以重複 Storyboard 的欄位，但必須帶 `storyboard: { storyboard_slug, revision }`，且投影值不得手改；版本不符就重讀來源，不做增量修補。
- 同層內唯一允許重複的是文件鍵：`id`、`chapter`（檔案身分）、`schema_version`、`kind`、`revision`。其餘同名字段必須改名或移到單一 owner。

## Alternatives considered

- 只寫文件、不做檢查：無法防止 map 與 144 個 `$defs` 漂移，等於下一個過期文件。
- 直接把 core 拆成九個 schema 檔：第一次 diff 過大，且九個 context 的切法尚未被跨 context 的 `$ref` 邊數驗證。
- 粗切成三塊（設定／模擬／製作）：比較安全，但把成人向與 Markdown 橋接藏在其他 context 裡，無法回答「這個 class 屬於誰」。

## Risks

- 九個 context 的切法若錯誤，owner 表會變成新的錯誤權威。緩解：標為 proposed，且超過 20% 的 `$defs` 需要 catch-all context 就停止。
- `scripts/schema-contexts.json` 是工具資料，放在 `scripts/` 而不放 `packages/knowledge/oh-story/`，避免隨 skill bundle 出貨；它是架構參考，不是執行資料。
- 檢查腳本若被納入 `pnpm verify` 卻尚未穩定，會阻擋無關的 PR。目前只提供獨立指令，不進 `verify`。

## Verification

`pnpm check:modules` 輸出十個 module 的計數，合計 144 個 core `$defs`，11 個測試全過；`node --test scripts/tests/module-edges.test.mjs` 3 個測試全過。

Stage 1 已在 worktree 執行：`Markdown.*` 十一類從 `core.schema.json` 移除，`Story.Document` 移除 bridge 分支。沒有另存檔案；正式的轉換 schema 是 `scripts/formal/md-json-node.schema.json`，由 `scripts/tests/md-json-schema.test.mjs` 驗證。grep 確認沒有任何程式或 skill schema 引用 `Markdown.*` 或 `Story.Document`，所以執行時行為不變；但 `Story.Document` 的合法集合確實縮小，這是刻意的契約變更。

```
pnpm check:contexts            4 pass
pnpm test:schemas              3 pass
pnpm test:schema-consistency   10 pass
pnpm test:json-schema          11 pass
pnpm assets:check              OK
pnpm assets:check:shared       OK
ael check --strict --depth     0 errors, 0 warnings
pnpm lint                      exit 0
```

## Landing

2026-12-22 對帳：module map、`scripts/schema-modules.json`、`pnpm check:modules` 與 module-edges 測試都已落地，現為 11 個 module。`BookTime` 與共用的 Delta 契約沒有 consumer，筆記自己已決定暫不新增；有新需求時另開筆記。本篇到此結案。

來源：本次對話的架構審查（2026-12-16）。
