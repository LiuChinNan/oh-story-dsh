# Agent Note: 場景、節拍與規範的共用型別

Status: Implemented（其餘項目已否決或取代，見 Landing）

相關：`.agents/notes/implemented/architecture/2026-12-13-character-state-container.md`（角色狀態容器）、`.agents/notes/implemented/architecture/2026-12-15-schema-naming-ledger.md`（同名欄位清單）。2026-12-16 對帳：`IntimacyScene` 已由 `IntimatePlan`（計畫）與 `IntimateRecord`（記錄）取代，`Cut` 已併入 `Sequence`；`Scene`／`Beat`／`Norm` 的共用型別提案仍有效。

## Problem

上一輪把成人內容併回敘事物件，但只做了最小版本，留下三個問題。

- `chapter-card.sections.scene` 的型別其實只放成人欄位（同意、高潮、事後照護），名字卻是一般的 `scene`。同一時間 `scene-plan` 有自己的 `Scene`，兩者形狀不同。
- `Beat` 在 `chapter-card` 與 `scene-plan` 各有一份，欄位不一致；成人術語 `term_id` 與 `sensation` 只長在其中一份。
- `Norm` 現在由 core 共用，但派閥規範與世界規範的差別（適用範圍、誰執行、是否成人）只能靠所在文件判斷，型別本身沒有說。

結果是同一個概念仍要靠上下文才讀得懂，這正是命名規則要消除的東西。

## Proposal

把三個概念升成 core 的共用型別，各文件只保留自己真正不同的欄位。

### Scene

`core.Scene` 是一幕的最小完整描述。

- `id`：自身身分；書內實體是 x-tag，大綱模板是 slug。
- `summary`：必填，一句話說明這一幕發生什麼。
- `goal`：這一幕要推進的目標。
- `place_id`：場景的 x-tag，選填。
- `cast_ids`：參與角色的 x-tag 陣列，選填。
- `emotion`：目標情緒。
- `beats`：`Beat` 陣列，必填且至少一個。
- `intimacy`：選填的 `IntimacyScene`，內含 `adult_only: true` 的門檻。
- `outcome`：這一幕結束時局面變成什麼。

`chapter-card.sections.scene` 改成 `core.Scene`；`scene-plan` 的 `scenes[]` 也改成 `core.Scene`。原本的 `IntimateScene` 縮成 `IntimacyScene`，只放 `consent`、`climax`、`aftercare`、`narrative_function`、`warnings`。

### Beat

`core.Beat`：

- `id`：自身身分。
- `beat`：必填，最小的局面轉變。
- `turn`：布林，是否為反轉點。
- `reveal`：誰在何時、用什麼方式知道。
- `term_slug`：成人術語，詞彙 slug，選填。
- `sensation`：感官關鍵詞，選填；有 `sensation` 就必須有 `term_slug`（`dependentRequired`）。

`chapter-card` 與 `scene-plan` 都引用它，不再各自定義。

### Norm

`core.Norm`：

- `id`：規範的穩定 slug。
- `statement`：必填，一句話的規範。
- `cost`：違反的代價或制裁。
- `scope`：`global` 或 `faction`，說明這條規範適用於整個世界還是單一派閥。
- `enforced_by`：選填，執行者的派閥 x-tag 或制度名。
- `maturity`：`general` 或 `adult`，讓成人規範可以被介面過濾。

派閥與世界的 `norms` 都是 `Norm` 陣列，差別由 `scope` 表達，不再由所在文件猜。

### body 鍵的檢視

`body` 目前有三種意思，提案如下：

- Markdown 未結構化的原文：改名 `md_body`，已套用到 24 份文件的根欄位。
- 成人身體：`CharacterAdult.body`，建議改成 `sexual_body`，讓 R-18 語意顯式，也與 `md_body` 永久分開。
- 天賦能力：`Abilities.body` 已改成 `vigor`，取自簡單英文的體能詞。

`md_body` 不建議改成 `sexual_body`：它是還沒對應到段落的 Markdown 原文，與身體無關，改名會讓讀者誤解。

### 鍵的處置

- `chapter-card.sections.scene`：保留，型別改成 `core.Scene`。
- `chapter-card.beats[].term_id`、`sensation`：移到 `core.Beat`。
- `world.sections.legality`、`institutions`、`places`：保留在世界文件，因為它們是世界的制度，不是規範。
- `world.sections.norms`、`faction.sections.norms`：共用 `core.Norm`。
- `IntimateScene`：改名 `IntimacyScene`，巢狀在 `Scene.intimacy`。
- `AdultNorm`、`AdultWorld`：已刪除，不再復活。

### Dramatic 的配對

同一組戲劇詞現在分散在五處，確實有重複。

- `Character.Dramaturgy`：`want`、`need`、`obstacle`、`stakes`、`secret`、`wound`。
- `ScenePlan.Scene`：`goal`、`obstacle`、`turn`、`exit`。
- `ChapterCard.Beat`：`beat`、`turn`、`reveal`。
- `Synopsis.ArcUnit`：`act`、`turn`、`chapters`。
- `World.DramaticRole`：`function`、`moves`、`payoff`。

重複與同義：

- `obstacle`：角色與場景各一份。
- `turn`：場景、beat、大綱各一份。
- `want` 與 `goal`：同一個驅動力，兩個名字。
- `secret` 與 `reveal`：一組，但一個是隱藏的事實，一個是揭露的時機，不該合併。

提案：

- core 新增 `Dramatic` 片段：`want`、`need`、`obstacle`、`stakes`、`secret`、`wound`、`turn`，全部選填。
- 各文件用 `allOf` 引用它，再各自要求自己的必填子集。
- `goal` 併入 `want`，或反之，只留一個。
- `turn` 只留一個名字，三處共用。
- `secret` 與 `reveal` 保持分開。

## Alternatives considered

- 維持現狀，用文件位置說明語意：`scene` 仍然可能只是成人場景，讀者要開 schema 才知道。
- 只改名稱，不建共用型別：`chapter-card.Scene` 與 `scene-plan.Scene` 會繼續各自漂移。
- 把成人欄位全部放進獨立 `adult` 物件：這是上一輪被製作人否決的方向。

## Risks

- 合併型別會讓 `Scene` 變成大雜燴；每個消費者都要判斷自己需要的欄位。以必填欄位收斂可以限制這一點。
- `Scene.intimacy` 若只是選填物件，成年門檻要靠驗證器，不能只靠結構；驗證器必須同時檢查 `adult_only` 與角色年齡。
- `scene-plan`、`chapter-card` 與 `story-long-write` 的腳本、測試、文件都要同步，漏一處就會出現新舊型別並存。
- `Norm.scope` 與 `maturity` 是新欄位，需要補 glossary 與文件；沒有書內 JSON 資料，所以不需要資料遷移。

## Landing

2026-12-22 對帳：已落地的是 `Norm` 的 `scope`／`enforced_by`／`maturity`、`Beat` 的 `term_id`／`sensation`、共用的 `Thread` 與 `core.Dramatic`；`md_body` 已從 schema 移除，`Abilities.body` 已改 `vigor`。

其餘項目沒有待辦：`core.Scene`、`core.Beat` 與 `IntimacyScene` 已被 `2026-12-19-scene-beat-norm-naming.md` 否決或取代，該筆記的結論是原案保留作歷史。這篇不需要拆工單。
