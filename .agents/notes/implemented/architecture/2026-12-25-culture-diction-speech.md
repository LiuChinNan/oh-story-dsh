# Agent Note: Culture／Diction／Relation.Speech——敬語社會與格差說話方式的規格

Status: implemented

## Problem

書要有敬語社會與格差說話方式，且整包 JSON 是直接丟給 AI writer 的：key 是 guide word，不是給人查表的欄位。既有 schema 只有角色級 `Character.Voice`（單面向，無聽話人維度），關係層沒有說話方式的家，書級也沒有文化規範的形狀。第一版提案用布林 `keigo_society: true` 開關，經 CK3 原始設定檔對照（`common/culture/cultures/00_japonic.txt`、`common/culture/pillars/`、`common/script_values/00_culture_values.txt`）後推翻：CK3 的文化是目錄指針的容器（`name_order_convention`、`head_determination` 等慣例槽），規範是帶 parameters 的型錄實體（`martial_custom_male_only.parameters`），實體之間的量測是命名分級＋乘數＋門檻（cultural acceptance：miniscule 1／minor 2.5／medium 5／major 10／massive 15，`CULTURE_ACCEPTANCE_MULT_KNOWS_LANGUAGE = 0.5`），不是布林。

## Decision

1. 說話方式分三層，各歸其家：
   - 個人嗓音層：`Character.Pragmatics`（`tenor`、`deixis`、`self_name`、`act`、`modality`、`register`、`target_voice`；source of truth 是抽取管線的原文欄位，逐字保真）。角色的 `Character.Identity` 增 optional `culture` 指向文化。
   - 關係差異層：`Relation.Edge.speech`（`Relation.Speech`：`rank_gap`、`from_voice`、`to_voice`、`turn`；`Speech.Voice`：`politeness`、`self_name`、`calls_other`、`tell`、`aftercare`、`sample_line`）。delta-only：只寫與個人嗓音不同處，無格差張力的關係整塊省略。
   - 文化規範層：`Culture.Document`（settings/cultures 單檔文件：`id`、`name`、`language`、`dictions`）與 `Diction.Document`（settings/dictions 單檔文件：`id`、`name`、`parameters`＝`Diction.Parameters`：`address_default`、`title_gap_keigo`、`group_bend`、`group_rule`、`when_breaks`、`world_rule`、`sample_line`、`intimacy_relief_at`、`nudity_no_exemption`，值皆為指南散文）。戲劇面規範仍留在 world 的 `Norm`（statement／enforced_by），機械面進 diction parameters，兩面分家。
2. 語體 gate 是驗證規則（book-lint `X007`，error 級）：edge 兩端任一端解析到帶 ≥1 diction 的 culture，就必須有非空 `speech`（from_voice 或 to_voice 至少一個）或非空 `speech_exempt`，兩者互斥；`speech.turn.at_chapter` 須為 ≥1 整數且 `how` 非空。gate 不看 schema、直接讀文件（容錯：dictions 接受根層或 sections 路徑、culture 接受 `culture:<id>` 與裸 id、端點接受 `character:<id>`）。
3. `turn`（語體改口事件）是戲劇詞，與 `Dramatic.turn` 同詞彙族；`Speech.Turn` 的 `$defs` 命名受限於 L002（至多一個點），不叫 `Relation.Speech.Turn`。
4. 薄 schema 佈線：`skills/story-proposal/references/data/culture.schema.json`（`$id` oh-story/culture/v1）與 `diction.schema.json`（oh-story/diction/v1），allOf 參照 module 文件 def 以 `kind.const` 收窄；`KIND_SCHEMA_FILES`、layout 的 `settings.cultures`／`settings.dictions` 目錄、`target-registry.md`、persona-map 部門歸屬同步。kind 清單 117 → 119。
5. `field-glossary.json` 登記新 guide key 並按身分 → 戲劇 → R-18 → CK3 形狀分層排序（`intimacy_relief_at`、`nudity_no_exemption` 歸 r18；`diction`／`culture` 文件結構歸 ck3_shape 已廢，lexically 歸 dramaturgy；其餘戲劇層）。

## Alternatives considered

- `keigo_society: true` 布林（否決）：規範不是可爾運算的開關；布林撐不起 N-vs-M 的量測與多文化書，CK3 的 culture／diction 形狀才有生長空間。
- 書級 `speech_norms` 一節掛在 prose-style（否決）：那些鍵（world_rule／rank_gap_rule／when_breaks／group_rule）是文化規範不是書的私產，放書級會讓每本日本背景的書重抄一套敬語規則；機械規範降級進 diction parameters，文化可共享，書級只留指針與覆寫。
- 純乙案：只在 `Character.Pragmatics` 加 `voices_by_audience` 聽話人索引（否決）：配對一致性無法驗證（兩張角色表各寫一半真相），key 不封閉，長篇後半語體漂移；乙層僅作舊書遷移的暫存格式，生成 relation 後由工具摺疊成 `Relation.Speech`。
- 每章格差 build 進角色快照（否決）：每個配對寫兩遍、SSOT 破裂；格差應 build 進每章關係快照（`speech_gap` 命名分級＋`group_talk`），此為未完成的下一階段（見 Consequences）。

## Consequences

- L009 強制五處讓步（guide 路徑軟化）：`Relation.Speech`／`Speech.Voice`／`Speech.Turn`／`Diction.Parameters`／`Character.Pragmatics` 用 `additionalProperties: true`、不宣告 required／minLength／minimum 範圍（`intimacy_relief_at` 的 0–100 寫在 description）。代價是 schema 不擋未知 guide 鍵，形狀紀律靠 code review 與 glossary。
- 製作人裁定（2026-12-25，選項三）：L009 引擎加「文件封套容器豁免」——在宣告 `kind` 與 `schema_version` 的封套物件內，被 required 的物件容器（如 `sections`）視為協議接線而非創作 guide，L009 不報；其內容鍵仍受 guide 規則管。`Character.Profile.required` 的 `sections` 已依此恢復，與兄弟文件（`Relation.Document` 等）慣例一致，張力根治。
- 未完成（下一階段）：每章快照的 `speech_gap` 命名分級 build（照 cultural acceptance 公式：base＝Title.level 差 × 0.5 同 diction 乘數＋attitude／intimacy 調整項→門檻翻轉）、`group_talk`（rank_order／mixed_register／bloc_address）生成、writer dump 分層組裝、demo minibook fixture。止損線：若調整項推不動，退回 diction 單一依據＋手寫格差敘述。
- AEL 規格同步（2026-12-25）：`.ael/system.k` 新增 `Decision("culture_diction_from_ck3")`（CK3 culture／diction 形狀、keigo_society 為日本文化參考 diction、speech_gap 命名分級量測模型、四個否決項）與 `Invariant("speech_gate_requires_voice_or_exempt")`（X007 語體 gate，scope shared_craft_scripts＋story_skills，兩個 component 的 preserves 已宣告），verifier 綁 `scripts/tests/book-lint-speech-gate.test.mjs` 並入 `ael.lock`（delta 僅此一條）。red-green 新鮮證據：同時變異 shared 源頭與 skill 副本的 `checkSpeechGate` → 12 fail（0 pass）；恢復 → 12 pass。
- `scripts/joern-key-evidence.mjs` 在本機不可用（`spawnSync joern EACCES`，LIT dump 缺 `--literals` 來源），`joern-key-evidence.json`／`md-key-aliases.json` 本輪未更新。

## Verification

- red-green：`node --test scripts/tests/book-lint-speech-gate.test.mjs` 實作前 12 案例（12 fail，`checkSpeechGate is not a function`）；實作後 12 pass（RED 斷言：帶 diction 文化、無 speech → `X007` error，訊息含 edge id 與兩端角色名）。
- 全套：`node --test scripts/tests/` → 1689 tests／1689 pass／0 fail（計數口徑：node --test 全 scripts/tests 目錄）。
- lint：`check-oh-story-schemas --base HEAD` exit 0；`sync-shared-assets --check` exit 0；`sync-layout-contract --check` exit 0；`build-kind-inventory --check` exit 0（119 kinds）；`annotate-oh-story-schemas --check` exit 0（231 schemas，missing 0）。
- AEL：`ael check --strict --depth` → 0 errors／0 warnings，coverage 373/373（100%）；`ael diff --base HEAD` 無語義 AEL 變更；AEL 指名 5 支 verifier 測試 55/55 pass。
- module 歸屬：`module-ownership`／`module-edges`／`context-labels` 12 pass（新增 9 個 $defs 已入 `scripts/schema-modules.json` ownership）。
