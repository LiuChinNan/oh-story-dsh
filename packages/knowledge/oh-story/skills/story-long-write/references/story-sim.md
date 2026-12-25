# 角色個人狀態與事件排程（story-sim）

> 輕量的 CK3 式模型：只給 AI 方向與排序，不做回合模擬，也不做勝負判定。數值只影響提示與排序。

## 什麼時候用

- 定角色、生 NPC，要設個性、技能、欲望、性欲類型時。
- 排卷綱、安排行事曆事件（校園祭、文化祭、修學旅行、卒業旅行、期末考、約會、社團活動、全國比賽）時。
- 寫作前要確認角色狀態、關係好感度或事件歷史是否合法時。

## 檔案位置

- 資料模型：`{skill 根}/references/data/story-sim/`（traits、skills、events、decisions、desires、intimacy-profiles、calendar、factions、places、species、items、scales、character-state.schema.json）。
- 角色狀態：`tracking/personal/<x-tag>.json`，一個角色一份。
- 卷綱：作者指定的 JSON 檔，建議 `outline/volume-{NNN}.events.json`。這份表是正典大綱產物：會改動它的寫入要先有已接受的 `volume-plan:{卷號}` 提案，見下方「卷綱落盤走提案優先」。
- 名冊有兩個來源，取聯集：`tracking/characters/*.json` 角色條目檔（`story-sim.js` 的 `readRoster()` 列出該目錄所有 `.json` 的檔名），加上 `tracking/_tracking-state.json` 這份 checkpoint 的 `context.active_character_names`。角色活狀態在條目檔，不在主帳：提交後主帳只留位置與帳簿，`character_snapshots` 是舊版初始化輸入（init input），新寫出的主帳不再帶角色快照（`characters` 為字串陣列的舊形仍會被認）。
- 個人狀態只單向讀這些來源，不回寫。`check-state` 在目錄模式用的就是上面那份名冊：名冊沒列到的角色只給 warning，不改任何檔案。

## 命令

```bash
node {skill 根}/scripts/story-sim.js validate
node {skill 根}/scripts/story-sim.js check-state tracking/personal/
node {skill 根}/scripts/story-sim.js catalog
node {skill 根}/scripts/story-sim.js registry [--json]
node {skill 根}/scripts/story-sim.js effective --states tracking/personal
node {skill 根}/scripts/story-sim.js derive --settings settings/characters --states tracking/personal --dry-run
node {skill 根}/scripts/story-sim.js npc --seed 7 --age 18 --faction kendo --out tracking/personal/0123456789abcdef.json
node {skill 根}/scripts/story-sim.js plan init --out outline/volume-001.events.json --volume 1 --start-month 9 --events evt-quiet-respite,cal-study-trip
node {skill 根}/scripts/story-sim.js plan regen --file outline/volume-001.events.json --keep 1,3,5 --states tracking/personal --start-month 9
node {skill 根}/scripts/story-sim.js plan edit --file outline/volume-001.events.json --slot 6 --event cal-school-festival
node {skill 根}/scripts/story-sim.js plan show --file outline/volume-001.events.json
node {skill 根}/scripts/story-sim.js replay --states tracking/personal --changes changes.json
node {skill 根}/scripts/story-sim.js reconcile --book {書目錄} --strict
node {skill 根}/scripts/snapshot.js project --file tracking/personal/{x-tag}.json --volume 1 [--chapter N] [--review .story/reviews/character/{id}.json] --json
```

`snapshot.js project` 只讀不寫：把一份角色狀態投影成卷邊界的通用 Snapshot（subject、volume、chapter、revision 加帶型別的條目），給 `Snapshot-Vol%d-Character` 這類讀模型用。它不回寫追蹤主帳。狀態有 `review_id: review:<id>` 時，它會讀 `.story/reviews/<kind>/<id>.json`，把帳本內嵌成一條 `Review` 唯讀副本；`--review` 可覆寫路徑。帳本不存在或不符合 `Review.Document` 時退出 1，不寫半成品。

`tracking/personal/` 的寫入一律歸 tracking（2026-12-24 製作人裁定）：`npc --out`、`replay --write`、`derive`、`plan apply` 寫到書的 `tracking/personal/` 時，都是先對該角色的 Review 帳本提 `personal` 候選，再立即 `apply` 投影並登記 checkpoint manifest；內容未變就不重複提案。`npc --out` 的檔名必須等於生成角色的 x-tag 檔（`<character_id>.json`），不符就退出 2、不寫任何檔；`tracking/personal` 以外的 `--out` 是獨立生成，直接寫檔，不動 tracking。

## 從設定投影角色狀態

`settings/characters/<id>.json` 是作者設定，`tracking/personal/<x-tag>.json` 是目前狀態。`derive` 把設定投影成狀態：

- 角色檔不存在時，用設定的 `identity`、`psyche.static_traits`、`psyche.dynamic_traits`、`psyche.wishes` 建一份新檔。
- 已存在時只往上合併：補缺少的特質、技能與渴望；技能等級只升不降。
- 冪等：第二次跑沒有變更；`--dry-run` 只印變更，不寫檔。
- slug 取 `identity.slug`，沒有才用文件 `id`；不是小寫 slug 就報錯，不猜。
- 投影後每份狀態都用 `validatePersonState` 驗證，錯誤時全部不寫。

`plan brief` 會把 `cast` 角色目前引用到的派閥（種類、影響力、立場、訴求）與場景（地形、屬性、五感）一起併進來，作為排卷綱的輸入。

## 卷綱落盤走提案優先（提案 → 接受 → 重跑）

卷綱（12 格事件表）是正典大綱產物，不是衍生快取，所以會改動它的寫入要先有決定在後面。檔名是 `volume-{0,}N.events.json` 且落在書目錄內時，`plan init`／`plan regen`／`plan edit`／`plan apply`／`plan accept`／`plan reject` 落盤前會在書的 `.story/proposals/accepted/` 裡找已接受、且會寫 `volume-plan:{卷號}` 的提案條目（`op` 是 create/replace/append 才算寫入，delete 不開啟門；卷號按 `targets.js` 的數字規範比對，`volume-01.events.json`、`volume-1.events.json` 與 `volume-plan:01` 都是同一個 `volume-plan:1`）。沒有已接受提案就什麼都不寫，列印下一步並返回非零；`plan apply` 在動角色狀態與觸發記錄之前就整條停。

不受門管：內容與盤上檔完全相同的冪等重寫（位元組沒變就不寫），以及作者自己命名、不是 `volume-{0,}N.events.json` 的工作檔，或不在書目錄內的檔。`plan show`／`plan brief` 與 `plan apply --dry-run` 只讀不寫，照舊不需要提案。

```bash
# 1) 把這卷的卷綱寫成提案（node 用 volume.next 或 opening.volume-outline）
node {story-proposal 根}/scripts/proposal.js create --book {書目錄} --input {提案.json}
# 2) 作者接受決定（accept 只記決定，不落卷綱檔）
node {story-proposal 根}/scripts/proposal.js accept --book {書目錄} --id {id} --all
# 3) 重跑原本的 plan 指令，這次才落盤
node {skill 根}/scripts/story-sim.js plan edit --file outline/volume-001.events.json --slot 6 --event cal-school-festival
```

要確認門的狀態可以單獨跑 `node {skill 根}/scripts/volume-plan-gate.js --file outline/volume-001.events.json [--book {書目錄}] [--volume N]`（0 = 可以寫，1 = 缺提案，2 = 用法）。提案與 target 的身分規則見 story-proposal 的 `references/target-registry.md`。

## 註冊表

`registry` 把每份 catalog 物件列成一列 `{type, id, name, md5}`：type 是 trait、skill、faction、place、event、calendar-event、decision、desire 或 intimacy-profile，md5 是 `MD5(type:id)` 的指紋。

- 指紋是查詢與碰撞檢查用，不是主鍵；id 仍是可讀的 slug。
- 同一個 id 在不同 type 會有不同 md5，因為 type 參與計算。
- 顯示名改名不會改變 md5；要重新命名物件時先查註冊表。

## 資料模型

- traits：人格特質，含七美德與七惡行；互為相反的特質不能並存。
- wishes：渴望清單 `{target_kind: trait|skill, id, level?, why?, priority?, awareness?, visibility?}`。技能渴望要有 catalog 有的 level；特質渴望不得有 level。排大綱時先看角色現在有哪些，再看他渴望什麼。
- abilities：六項天賦能力（diplomacy、martial、stewardship、intrigue、learning、prowess），鍵名參考 CK3；只作排序與提示，不做勝負判定。
- static_traits：人格特質條目 `{id, awareness?, visibility?}`，很少變。`awareness` 是自己知不知道（known／subconscious／denied），`visibility` 是別人知不知道（public／secret）。
- dynamic_traits：會獲得、升級或失去的角色修飾，每筆有 `kind`：
  - `skill`：catalog 技能加等級；`since_chapter` 0 代表開場自帶，作者升級時改 `level` 與章號，程式只驗證，不自動模擬。
  - `condition`：傷勢、詛咒、心結等，`severity` 1–5。
  - `job`：職務、雇主 `employer` 與 `income`；收入只記錄，不自動累加。
  - `faction-role`：派閥 id、`role`（leader／officer／member）與 `visibility`（public／secret）。同一個派閥只能有一個角色。
  - `student`：`stage`（high-school／university）與 `year`；高中 1–3，大學 1–4。
  - `place`：場景 id，必須存在於 places.json。
  - `region`：地理區域的自由 id；故事內的具體地點用 `place`。
  - `claim`：對某個位置或資源的主張，含 `basis`、`strength`（0–100）與 `contested_by_slugs`。
  - `aversion`：不喜歡或拒絕接觸的東西，含 `target_kind`（character／trait／skill／faction／place／concept）、`severity`（1–5）、`reason`，以及和 wishes 一樣的 `awareness`／`visibility`。
  `place` 與 `region` 同一時間最多一個生效中（沒有 `until_chapter` 的條目）。每筆都可帶 `awareness`（自己知不知道）與 `visibility`（別人知不知道）。
- abilities 與 dynamic_traits 的 skill 同名時（martial、intrigue、learning），`abilities.<id>` 是天賦、`dynamic_traits` 的 `skill` 是後天訓練，兩者分開記。
- body：靜態體表檢查表：身高、體重、膚色（skin_tone、skin_texture）、毛髮（hair、facial_hair、body_hair）、眼（eyes）、臉（face）、身形（build）、可辨識特徵（marks）、三圍（bust_cm、waist_cm、hip_cm）與成人形貌（breasts、pelvic_region）。三圍是所有角色都可填的一般量測；`breasts.japan_cup` 是整體日本罩杯，值域 AA 到 J，與左右體積分開。
- outfit：穿著清單，每套有 id、name、occasion、garments、accessories、condition 與 since_chapter。
- init：Profile 的初始值（dynamic_traits、abilities、health、stress、life_state、relationships、history、holding_resource、holding_items）；State 以它為基線，只存後來的差異。
- skills：技能目錄，每項有 group 與連續遞增的 levels（等級與效果）。
- desires：欲望強度 0..100；事件的標籤會與欲望的 eventTags 對分。
- intimacy：性欲類型，含四軸（感官、交換、禁忌、展演）與三層（核心、反差、隱藏）；只描述心理傾向，不描述行為。
- calendar：固定時間事件（校園祭 10 月、文化祭 11 月、修學旅行 5 月、卒業旅行 6 月、期末考 1 月）與可選時間事件（約會、社團活動、全國比賽，各有可排窗口）。
- factions：派閥（家族、門派、勢力、社團都算）。`id` 是 x-tag，`slug` 是可讀 handle。可帶 kind、leader、members、power、stance、demands 與 pretext（行動名目，對應 CK3 的 casus belli）。`grants_traits` 是成員繼承的特質；`grant_conditions` 以特質 id 為鍵，條件不成立時該特質不授予。派系不再內嵌 `titles` 或 `hierarchy`：所有職稱／虛構／宗教頭銜都是 `settings/titles/<slug>.json` 的 x-tag `Title`，帶全域有序 `tier`、`default_register`（敬格／平格）與選擇性的 `grants_traits`／`demands`；角色卡以 `sections.title_ids` 持有，`faction-role` 條目以 `title_id` 指向它，最高 tier 決定別人對持有者的預設語體。
- places：場景與地點的長期記憶，含地形（terrain，鍵名參考 CK3 並改 kebab-case）、屬性（travel_danger、fertility、supply_limit、atmosphere）、五感（sight、sound、smell）與上層地點 `parent_id`。`id` 是 x-tag，`slug` 是可讀 handle。
- species：種族，例如人類、精靈、獸人、靈體；`grants_traits` 是成員天生繼承的特質 id，`grant_conditions` 可逐項加條件。角色的 `species_slug` 指向它。
- items：通用道具 `{id, slug, name, category, description?, tags?, integrity?, holder_id?: "character:<slug>" | "faction:<x-tag>", owner_id?: 同上}`；`id` 是 x-tag，`slug` 是可讀 handle。`holder_id` 是現在持有、`owner_id` 是所有權，一律寫成 `Ref` 字串（不再有 `{kind, id}` 物件）：character 用角色的 slug，faction 用派閥的 x-tag。生命週期與備註（`since_chapter`、`until_chapter`、`note`）來自 core 的 `Period` 片段，不在道具檔另開一套欄位。

繼承：物種與派閥的特質是推導出來的，不複製進 `static_traits`。角色加入派閥（`faction-role`）就繼承該派閥的 `traits`，離開就自然失去；`effective --states` 會列出每項特質的來源（static、species:<id>、faction:<id>）。
- events／decisions：事件與決策；`conditions` 除了具名鍵（traits_any、skills_min、age_min 等）可加通用的 `expr`，見下節。relations：`target_character` 加 `attitude`（-100..100）、可選 `kind`（family／romance／alliance／rivalry／mentor／debt／other）；`kind=alliance` 時可帶 `alliance`（婚姻／防禦／進攻、接受度、義務、是否破裂）；成年角色可帶 `intimacy`（intimacy_profile_id、level、axes、layers），未滿 18 歲由 `adult-only` 硬擋。

## 通用條件式（GrantCondition）

形狀是遞迴的 `all`／`any`／`not`，葉節點是 `{ field, op, expected }`：

```json
{ "all": [
  { "field": "age", "op": "gt", "expected": 20 },
  { "field": "skill:japanese", "op": "gte", "expected": 2 }
] }
```

`op` 是 `eq`、`ne`、`gt`、`gte`、`lt`、`lte`、`in`、`exists`。不存在的 fact 一律視為不成立，只有 `exists` 能分辨有無，所以打錯字不會誤授予。

- species／faction 的 `grant_conditions`：可用 `age`、`health`、`stress`、`species`、`skill:<id>`、`trait:<id>`、`faction-role:<id>`。
- 事件／決策的 `conditions.expr`：同一組 fact，並會與具名條件一起檢查；事件寫進角色 `history` 時會實際評估。
- 概念 `apply.when`：在設定編譯時評估，可用 `class`、`name`、`status`、`type`、`subtype`，以及角色文件 `identity` 的 `age`、`gender`、`species`、`origin`、`slug`。`gender` 只從角色設定文件讀，不進個人狀態。

## 每書 catalog

每本書可以在 `.story/story-sim/` 放自己的 catalog 檔，檔名與內建相同（traits.json、skills.json、events.json、decisions.json、desires.json、intimacy-profiles.json、calendar.json、factions.json、places.json、items.json、species.json、scales.json）。只建要改的檔，不必整份複製。

- 疊加規則：以 id 為鍵合併；同 id 的項目逐欄位深合併（陣列整個取代），新 id 追加。文件層級的其他欄位由書內版本覆蓋。
- 每本書的 trait、skill 與 adult terms 因此各自獨立；adult terms 仍是在 traits.json 裡 group 為 `adult:<category>` 的條目。
- 要移除內建項目時，在書內檔案加 `remove_id_list`：`{ "remove_id_list": ["craven"] }`。清單裡的 id 對 catalog 內所有帶 id 的項目生效；同一個 id 不能同時被覆蓋與移除，指向不存在的 id、重複 id，或同時出現在多個清單的 id 都會直接失敗，不會默默忽略。
- `--data <dir>` 是整份取代，不做疊加，供測試或另一套 catalog 使用。
- 書的位置由 `--book`、`--states`、`--file`、`--out`、`--settings`、`--changes` 或 `--path` 往上找到含 tracking／settings／chapters／outline 的資料夾。

## 成年門檻（書級宣告）

- 成年邊界只在書級 `adult_profile.adult_only` 宣告一次；不在角色層或場景層重複硬擋。
- 三圍（measurements）、性欲類型（intimacy）與親密關係不再因年齡被 linter 擋下；事件的 `ageMin` 是一般事件條件，不是成人 gate。
- 場景層（`Sequence.Scene.intimate_plan`）只記同意、強度、界限、事後照護與警告；這些是 AI model 與寫手的職責（2026-12-18 製作人裁定）。

## 卷綱排程

1. `plan init` 建立 12 格；`--events a,b` 依序填入事件、章號與月份，寫檔前先驗證。
2. `plan regen --keep 1,3,5` 只重排其他格，被保留的格子內容不變。
3. `plan edit --slot 6 --event ...` 單格修改；固定時間事件會自動帶入月份，換事件會清掉舊評分。`--cast a,b` 指定這一格涉及的角色，`--option id` 指定事件選項。
4. `plan accept --slot N` 接受一格；`plan reject --slot N --reason ...` 否決一格，事件會進 `rejected_events`，之後的 `plan regen` 永久避開。`plan regen` 會自動保留 accepted 的格子。
5. 每格可以帶 `goal`（推進目標）、`emotion`（目標情緒）、`place`（場景 id）、`note`（作者指示）；`plan edit` 用 `--goal`、`--emotion`、`--place`、`--note` 設定。
6. `plan brief --file ... --states tracking/personal` 把角色現況解析成人看得懂的名字、技能等級效果、渴望與已排節拍，直接當 AI 編劇的輸入。
7. `plan apply --file ... --states tracking/personal` 把事件選項的 effects 套到 `cast` 的角色：技能升等級、特質進 `static_traits`、屬性加減、尺度升降、`stress`／`health` 加減；`--dry-run` 只印變更。已套用的格子標成 `applied`，重跑不會重複套用。
8. 起始月存在計畫的 `start_month`；`plan regen` 換起始月時，保留的格子也會跟著重驗。
9. `plan show` 檢視。驗證會擋固定事件錯月、月份倒退、事件重複與章節倒退。
10. 驗證失敗的計畫不會寫檔。

## 公式效果與隨機

事件的 option 效果是 `effects` 物件，鍵是目標，值是整數或帶機率的物件。

- 鍵：`stress`、`health`、`ability:<id>`、`skill:<id>`、`trait:<id>`、`relation:<slug>`、`event:<tag>`、`step:<scale>`。
- 整數值：直接加減，例如 `"ability:charm": 1000`。
- 物件值：`{amount, chance, min, max, op}`。`chance` 是 0 到 100 的發生機率；`min` 與 `max` 同時存在時改用隨機幅度；`op` 是 `add`（預設）或 `set`。
- `step:<scale>` 沿 `scales.json` 的有序值移動，超出兩端就停在端點。例如 `"step:japan-cup": 2` 把 B 移到 D（目標是 `body.breasts.japan_cup`）。
- `abilities` 的鍵可自由命名，沒有上限；`social`、`combat`、`craft`、`insight`、`lore`、`body` 只是預設鍵。

隨機由卷綱的 `seed` 決定，同一份計畫重跑得到同樣結果。機率沒中時，changes 會記一行「機率未命中」，狀態不變。

## 格差與預覽

`effective --states` 除了特質來源，也會列出每個人的格差：全域位階，以及每個派系內的位階與方向。`global` scope 的職位計入全域，`faction` scope 只在派系內有效；兩者相差兩級以上時標成「內高外低」或「外高內低」。

`preview --states <dir> --changes <file>` 重播變更但不寫檔，逐欄位印出 `↑`／`↓` 的差異與格差移動，供作者在套用前檢查。`plan brief` 會帶入目前的格差，排卷綱時可當提示。

## 角色設定 → 追蹤 → 分析回寫

1. `character-designer` 从 prompt 产生 `settings/characters/<slug>.json`。
2. `story-sim.js derive --settings settings/characters --states tracking/personal` 投影初值：只补缺、只升等级，不覆盖既有状态。
3. 排卷纲时用 `plan brief` 读角色现况与渴望；`plan apply` 把事件效果推进状态。
4. `story-long-analyze` 读完既有章节后，把证据写成 `state-changes` JSON：`{chapter, character, action: add|set|remove, entry|kind+id, reason}`。
5. `story-sim.js replay --states tracking/personal --changes <file>` 依章节顺序重播并比对磁盘状态。出现 `DRIFT` 时先修章节或变更清单，不直接写回；确认后才加 `--write`。
6. 回写会改到书时先走 `story-proposal` 提案，作者 accept 后才套用。

## 對帳（reconcile）

`reconcile` 從逐章記錄的機器可讀變更重建角色狀態，再與 `tracking/personal/<x-tag>.json` 比對；只報漂移，不改檔。

- 在 `tracking/records/ch-{NNN}.md` 放一個 `changes` 圍欄區塊：

  ```changes
  { "chapter": 12, "changes": [ { "character": "lin-wan", "action": "add", "entry": { "kind": "skill", "id": "japanese", "level": 2 } } ] }
  ```

- 章節依序取：每筆變更的 `chapter`、區塊的 `chapter`、記錄檔名（`ch-012.md`）或標題（`# 第12章`）。
- 沒有 `changes` 區塊、區塊不是合法 JSON 或無法判斷章節的記錄列在 `skipped`，不猜語意。
- `node {skill 根}/scripts/story-sim.js reconcile --book <書目錄> [--strict] [--json]`：預設有漂移仍退出 0；`--strict` 有漂移退出 1；未知角色是錯誤，退出 2。

## 驗證

`pnpm test:story-sim`（node:test）。

`node {skill 根}/scripts/story-lint.js --book <書目錄>` 一次檢查資料模型、角色狀態、卷綱、候選稿與反推草稿（`pnpm test:story-lint` 測它）。
