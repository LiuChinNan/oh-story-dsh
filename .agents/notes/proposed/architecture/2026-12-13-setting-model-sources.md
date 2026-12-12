# Agent Note: 設定模型的四個來源與欄位提案

Status: Proposed

## Problem

OH Story 的設定 schema 已經有 envelope、kind 與 core `$defs`，但許多段落只有空殼或無法定義：角色 `identity`／`dramaturgy`／`relations`／`arc`、世界觀的 `laws`／`reveal`／`dramatic_role`、`premise.benchmarks`、`prose-style.rhythm`／`taboos`。Oh Story 上游本身沒有這些欄位的固定來源，硬猜會製造錯誤資料。

## Sources

我實際查過的四個來源：

- `github.work.novel.antqueen_2029` 的設定庫（`wiki-root/raw/蟻后的前夜/設定`，經 `settings` symlink 進入）：角色卡、氏族、世界概念、`關係.md`、`文風.md`、`題材定位.md`、`概念檔規格.md`、`術語總錄.md`、`年月日.md`。
- `github.ai.novel.novel-studio`：`_templates/` 的 character、faction、world、relations、state-card、chapter-card、volume-outline，以及 `bible_index.py` 的索引／合併模型。
- `github.ai.novel.*` 其他專案：以框架與寫作流程參考為主（結構、beat、設定管理），不取特定作品的內容。
- CK3 `common/`：traits、skills、council positions、court positions、character memory、decisions、events 的資料語法。
- `github.work.wenyi/state`：一本日文 R-18 長篇的翻譯狀態（1.8 GB、11817 份 JSON）。頂層是 `manifest`、`analysis`、`canonical`、`character`、`term`、`voice_rules`、`context`、`report`、`usage`，加上 `chapters/chN.json` 與 `reviews/`。

## Proposal

### Character

來源證據：蟻后角色卡的固定行包括姓名、氏族、身分、班級、身體檔案、人格反差、語態、追求、手段、代價、隱藏幻想、私密禁忌與破裂條件、四態反應庫、弧線、與主角關係現況。novel-studio 的 character 模板是「一句話／外在／內在／說話方式／關係／角色弧線／備註」。

提案欄位：

- `identity`：`name`、`aliases`、`role`、`age`、`clan_id`、`school_status`、`rank_id`、`adult_only`。
- `appearance`：`summary`、`marks[]`、`body[]`。
- `psyche`：`summary`、`persona`、`four_states {composed, crack, collapse, after}`、`fears[]`、`desires[]`。
- `voice`：`register`、`public_voice`、`inner_voice`、`rating`。
- `dramaturgy`：`want`、`need`、`obstacle`、`stakes`、`secret_desire[]`、`taboo`、`breaking_condition`、`means`、`cost`。
- `relations`：指向 `relationship-map` 的 edge id，不重複存一份。
- `arc`：`beat`、`chapter`、`change`。

### Relationship map

來源證據：`關係.md` 的每組關係有 A／B、類型、傾向、現狀、起始章、變化節點，另有「人際刻度（三度設計）」與核心衝突關係。

提案：`edges[]` 的每筆是 `{ from, to, kind, tendency, state, since_chapter, change_at, degree }`。`degree` 是一度／二度／三度；三度以外路人化。這比現在的 `{from,to,kind,opinion,note}` 更貼近真實資料。

### World

來源證據：`總綱.md` 有世界硬性禁令、時間軸錨點、社會制度；`概念檔規格.md` 規定每個概念檔有 META、發想原文、生效、失效、效果 Reviewed／Suggested 與可變階段制；`年月日.md` 是生效簿。

提案：

- `laws[]`：`{ id, statement, scope, active_from, active_until, phase }`。生效與失效是欄位，不是敘述。
- `cost`：`{ price, payer, limit }`。
- `reveal`：`{ reader_at_chapter, characters_at_chapter, method }`。
- `dramatic_role`：`{ function, moves[], payoff }`。
- `mechanics[]`：`{ heading, text }`。

### Premise

來源證據：`題材定位.md` 有基本資訊、標籤清單、爽點體系、名場面清單、終局底牌與晉升台階。

提案：`direction { genre, audience, tone }`、`selling_points[]`、`benchmarks[]`（外部對標；沒有就明確空陣列）、`tags[]`、`payoffs[]`、`endgame`。

### Wenyi state

`state` 是翻譯流程的狀態，不是故事正典，但它的形狀可直接借用：

- `analysis.json`：書級分析，含 `content_rating`、`genre`、`tone`、`style_guide`、`narration`、`pacing`、`register`、`dialogue_style`、`rhetoric`、`characters[20]`、`terms[232]`。
- 每個角色的 `pragmatics`：`tenor`（對誰說話、怎麼說）、`deixis`（自稱與稱呼）、`stance`、`act`、`modality`、`register`、`target_voice`。這是 register 理論，不是劇情，但正好是 `voice` 與 `relations` 缺的欄位。
- `canonical.json`：`terms`（含 `aliases`、`manual`）與 `conflicts[]`（`canonical`、`key`、`values`、`resolved`、`reason`）。`conflicts` 是一致性檢查的機器可讀結果，可對應 `book-lint`。
- `voice_rules.json`：`speakers` 與標點規則。
- `report.json`：`summary` 與 `open_conflicts[]`。
- `chapters/chN.json`、`character.json`、`term.json`：按章索引的逐章狀態。

可借的詞彙：`tenor`、`deixis`、`stance`、`modality`、`register`、`target_voice`、`conflict`、`resolved`、`reason`。

不可借的：它把 `canonical` 用在翻譯術語，不是故事正典；它的章節狀態是翻譯進度，不是劇情追蹤。

### Prose style

來源證據：`文風.md` 有句長與分段、標點與符號習慣、人稱與內心獨白、對話與潛台詞、情緒與感官節奏、續寫注意、章節改寫與篇幅。

提案：

- `voice`：`register`、`person`、`tense`、`narrator`。
- `diction`：`preferred_words[]`、`banned_words[]`、`punctuation`。
- `rhythm`：`sentence_median`、`paragraph_max`、`dash_per_1k`。
- `taboos[]`：明列的禁則。

## Adversarial review

- 不把蟻后專案的成人內容帶進通用 schema；只取欄位形狀與驗證方式。
- 不把 x-tag 標記系統硬塞進 OH Story；它是該工作區的受控詞彙機制。可借的是「術語表＋產生節」的概念，不是它的 id。
- 不複製 CK3 的遊戲資料；只借 catalog、scalar map、trigger／effect 分離。
- 不是每份文件都需要所有段落。`required` 只放真正必要的，其餘是 optional 或 undecided。
- 角色關係只在 `relationship-map` 存一次；角色卡的 `relations` 存 id 參照，避免兩份真相。

## Risks

- 欄位變多會讓 schema 肥大；先做 character 與 relationship-map 兩個 kind。
- 遷移 parser 只能做保守抽取；未對應內容留 `body` 或 `notes`。
- 跨專案借形狀時，詞彙會混用（例如 `rank`、`title`、`degree`）；需要 glossary 先行。

來源：`github.work.novel.antqueen_2029` 的 `設定/`；`github.ai.novel.novel-studio` 的 `_templates/` 與 `studio/bible_index.py`；CK3 `common/` 的資料結構；本 repo 的 `migration-map.json` 與 kind schemas。
