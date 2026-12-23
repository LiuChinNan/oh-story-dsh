# Schema 同名不同形欄位裁定

Status: Proposed

註（2026-12-23）：命名規則已改為「每個 domain 用最具代表性的名詞，同字可在不同 domain 各用一次；不為全局唯一而改名」。本文件的 `rename`／`split` 分類是在舊的全局唯一規則下做的，行動前要重新裁定；只有同一個父物件裡同名不同義才仍算 `rename`。以 2026-12-23 的審計輸出重跑同父檢查（same parent = 去掉路徑最後一段後相同的 example），122 組都沒有同父同名不同義，因此全部維持 `keep`，先前的 11 組 `rename` 與 6 組 `split` 已被取代。

## 口徑

以 `pnpm audit:naming --json` 的 122 組為母體，一組一行，沒有未分類的組。形狀數是該名字在不同 schema 位置出現的型別簽章數，不是檔案數。計數口徑為屬性名實例；skill 目錄下的同步副本由共享來源去重。

## 判準

只有同一個名字在同一個視角裡承載兩個概念時才改。分類：`keep` 保留、`unify` 同概念但型別較弱應改用共用 ref、`rename` 不同概念應改名、`split` 一組混了資料與身分或計數與清單。

## 裁定

- `id` keep 9：身分屬性；形狀隨元素不同（XTagId／Slug／Identifier），語意都是「這個物件的穩定身分」。
- `status` keep 7：各 kind 的生命週期不同；promise／open-thread／secret 的狀態 enum 已裁定不合併。
- `schema_version` keep 6：各 module 的版本常數，值不同是版本，不是概念衝突。
- `audience` split 5：三種受眾：揭露受眾（knowledge）、beat 揭露對象（narrative）、作品市場受眾（premise）；前兩者共用 RevealAudience，premise 改 market_audience。
- `places` split 5：目錄物件、狀態引用、視覺條目、成人場所與計數混用；依角色改名，計數改 place_count。
- `desires` split 4：心理描述（psyche）、狀態物件（state）、R-18 slug（intimacy）、模擬 catalog 四種；只有 catalog 保留 desires。
- `holder_id` unify 4：都是持有者身分；PartyRef 應擴充 Ref，其餘字串改用同一個 ref。
- `items` split 4：catalog 物件、提案條目與計數混用；計數改 item_count。
- `notes` keep 4：都是自由備註；scene-plan 的物件是結構化備註，必要時另名 notes_view。
- `op` keep 4：不同 DSL（effect／condition／proposal）的操作子，父物件已界定語意。
- `outcome` rename 4：review 的 outcome 是裁定（accept／reject）；simulation EventOption.outcome 改 result。
- `stance` rename 4：social 的 stance 是政治立場 enum；Faction.State.stance 是逐對象的自由描述，改 stance_notes。
- `apply` keep 3：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `at` keep 3：拒絕時間、review 時間戳、追蹤章節時間，父物件不同。
- `awareness` keep 3：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `category` keep 3：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `chapter` unify 3：都是章號；knowledge-report 的 integer 改用 ChapterNumber。
- `characters` keep 3：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `cost` rename 3：social Norm.cost 是文字代價，改 cost_note；其餘兩處保留。
- `counts` keep 3：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `factions` keep 3：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `from` keep 3：時間區間的 from、關係邊的 from、遷移列的 from 各自在父物件內只有一個意思。
- `goal` keep 3：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `group` keep 3：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `hidden` keep 3：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `identity` keep 3：section、current 摘要與 faction identity 分屬不同元素。
- `origin` keep 3：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `position` keep 3：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `priority` keep 3：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `reader` rename 3：Knowledge.Fact.reader 是讀者揭露視圖、report.reader 是讀者知識彙總、Reveal.reader 是布林；布林改 reader_visible，report 根改 reader_knowledge。
- `scenes` keep 3：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `schema` keep 3：各文件信封的版本字串。
- `species` split 3：identity 的 species 是角色所屬、catalog 是清單、output 是計數；計數改 species_count。
- `state` keep 3：角色狀態摘要、快照條目、追蹤文字，父物件不同。
- `tags` rename 3：三個領域不同義：content_tags（R-18）、effect_tags（模擬）、item_tags（世界）。
- `target` keep 3：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `target_kind` rename 3：三個元素各自的目標型別域，加元素前綴（wish_target_kind 等）。
- `to` keep 3：同上。
- `visibility` unify 3：都用 core Visibility。
- `voice` keep 3：section、身體聲音字串、prose voice 分屬不同元素。
- `abilities` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `accepted_at` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `active_from` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `active_until` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `all` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `any` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `attitude` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `axes` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `beats` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `belief_state` unify 2：knowledge-report 的 string|null 改用 BeliefState。
- `body` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `cast_slugs` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `chapter_range` unify 2：volume-outline 的字串改用 Text 或結構化 range。
- `character_id` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `claims` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `condition` rename 2：服裝是穿著狀態（worn／stored／ruined），物件是完整度（intact／damaged／destroyed）；物件端改 integrity。
- `confidence` unify 2：knowledge-report 的 integer|null 改用 Percent。
- `conflicts` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `created_at` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `decisions` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `direction` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `domain` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `effect_id` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `emotion` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `event_slug` unify 2：narrative Trigger 的字串改用 Slug。
- `events` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `evidence` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `fact` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `fact_id` unify 2：Beat.RevealMove 的 Ref 與 core Fact.fact_id 是同一個身分域。
- `facts` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `hierarchy` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `importance` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `institutions` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `intensity` rename 2：volume-outline 的章壓力是 pressure；R-18 的 intensity 保留。
- `item_id` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `learned_from` unify 2：knowledge-report 的 string|null 改用 BeliefSource。
- `level` rename 2：SenseEntry.level 是 Percent 敏感度，改 sensitivity；Wish.level 是目標等級。
- `location` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `members` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `method` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `month` unify 2：都是月份；narrative 的 integer|null 改用 core Month。
- `name` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `not` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `option_slug` unify 2：narrative Trigger 的字串改用 Slug。
- `options` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `owner_id` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `parent_id` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `parent_item_id` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `participants` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `phase` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `point` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `reader_note` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `rejection` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `relations` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `resources` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `reveal` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `reveal_state` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `reveals` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `review_id` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `rhythm` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `role` rename 2：volume-outline 的 ChapterPressure.role 是壓力角色，改 pressure_role；FactionRoleEntry.role 指向 Faction.Role。
- `scope` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `secret` split 2：Dramatic.secret 是隱藏事實（字串），Knowledge.Fact.secret 是旗標；前者改 hidden_fact_id 指向 Fact。
- `secrets` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `section` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `sections` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `severity` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `since_chapter` unify 2：都是章標記；角色端改用 core ChapterMark。
- `slug` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `sound` unify 2：scene-plan 的字串改用 Text。
- `stage` rename 2：chapter-cuts 的 stage 是流程階段；StudentEntry.stage 是學校階段，改 school_stage。
- `stakes` unify 2：tracking-secret 的字串改用 Text。
- `story_time` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `subject` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `subject_id` unify 2：report 的 string|null 改用 Ref。
- `summary` unify 2：book-outline 的字串改用 Text。
- `supersedes` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `target_id` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `title` unify 2：book-outline 的字串改用 Text。
- `value` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `volume` keep 2：情境差異：同名只在不同父物件或不同 kind，語意相同。
- `word_target` unify 2：volume-outline 的字串改用 Text。

## 統計

- keep：87 組
- unify：18 組
- rename：11 組
- split：6 組

來源：`pnpm audit:naming`（2026-12-22）；`.agents/notes/proposed/architecture/2026-12-22-remaining-schema-name-collisions.md`。
