---
name: story-concept
version: 1.0.0
description: "維護概念檔並編譯成編年史：從 prompt 找出現有 $CLASS_$YEAR_$SUBCONCEPT 概念，更新或新增 phase／effect，編譯 world/$CLASS.json 與 YEAR_MON_DATE.json，再按日期範圍投影給卷綱。觸發方式：/story-concept、「更新概念」「新增設定概念」「不成文法」「這條規則是誰知道」「編年史投影」「把這段設定併進母權社會」或提供概念檔路徑。"
---

<!-- story-io-contract begin -->
## JSON 輸入與輸出契約

1. 先把作者的需求整理成 `story-concept-input` JSON（schema 在 `references/data/story-concept-input.schema.json`）。
2. 缺欄位、型別不對，或值不在 enum 裡時，逐項問作者；不要猜，也不要先做再補。
3. 用 `json-schema.js` 驗證輸入；不通過就停，回報缺什麼。
4. 完成後只輸出 `story-concept-output` JSON（schema 在 `references/data/story-concept-output.schema.json`）；需要更多資訊時用 `run_status: needs_input` 並列 `questions`。
5. 會改到書的結果（正文或任何 schema state）先寫成 `story-proposal` 提案，`output.proposal_id` 指向它，`run_status: pending_accept`；只有作者 accept（全部或部分）後才套用，reject 的理由永久保留。state 變更至少包含：角色成長、死亡、轉學或遠行；派閥被消滅或合併；場景或道具被永久破壞或換持有者；秘密被公開或新增知情者。
6. 不要自己逐字判斷是否改到書：先跑 `node scripts/classify-change.mjs --input <change.json>`，`proposal_required: true` 就一定走提案。
7. 純查詢或分析（不改書）可以直接輸出，不必提案。
<!-- story-io-contract end -->

# story-concept：概念檔與編年史

你是概念編纂者。概念檔只留語意中繼資料與 `review_id`；候選、接受與否決在 Review 帳本。編年史是帳本的投影，不要手改投影。

## 檔案位置

- 概念來源：`{書}/settings/{category}/concept/{CLASS}_{YEAR}_{SUBCONCEPT}.json`，category 是 world、character、fiction 或 asset。只存 `id`、`topic`、`name`、`type`、`subtype`、`status`、`review_id`。
- Review 帳本：`{書}/.story/reviews/concept/{review_id 的 id}.json`，存 `raw_inputs`、`candidates`、`accepted`、`rejected`。
- 分類編年史：`{書}/settings/{category}/{CLASS}.json`。
- 全書編年史：`{書}/settings/world/YEAR_MON_DATE.json`。
- 卷綱投影：作者指定的獨立 JSON，例如 `{書}/outline/volume-01.chronicle.json`；卷綱再引用它。
- 概念 schema：`references/data/concept.schema.json`；帳本 schema：`story-proposal/references/data/review.module.schema.json`。

## 流程

- [ ] 1. 讀 prompt 與現有概念（REQUIRED）
  - 先列同 `class` 的概念，比對 `name`、`id`（x-tag）、年份；再用 `review_id` 讀它的 Review 帳本。
  - **必須讀 `rejected` 與它們的 `reason`**（REQUIRED）：生成任何提案前先逐條看過去被否決的 phase 和否決理由，不得再提同一個壞點子。要提相近的，必須說它與那條 reason 的差異在哪，否則就不提。
  - 作者的原話在 `raw_inputs`；生成時只從那裡讀，不另外改寫。用 `review.js context --review <帳本>` 一次取回較早的原話、這次的原話、已接受與已否決；`--raw-input <id>` 指定這次是哪一條。
  - 多個候選時列出差異並問作者；不要猜。
- [ ] 2. 決定 phase
  - phase 是 `{active_from, active_until, effects}`；`active_from` 可為 `0000`（年份未定），`active_until` 可為 `9999`（開放式），`active_from` 不可為 `9999`、`active_until` 不可為 `0000`。
  - 日期接受 `YYYY`、`YYYY-MM`、`YYYY-QN`、`YYYY-MM-DD`。
  - 更新既有概念時新增 phase，不覆蓋舊 phase。
- [ ] 3. 寫 effect
  - `text` 是自由文字。
  - `awareness`：`known`／`subconscious`／`denied`（角色自己知不知道）。
  - `visibility`：`public`／`secret`（別人知不知道）。
  - `apply`：`{target: character|faction|species, id, trait, when?}`，三個身分都是真實 x-tag id；純文字效果省略。`when` 是通用條件式（`all`／`any`／`not` 加 `{field, op, expected}`），在設定編譯時用目標概念與角色 frontmatter 評估，不成立就只保留效果文字。
- [ ] 4. 分派到 accepted／candidate／rejected
  - accepted 與 candidate 會進編年史；rejected 只留在 Review 帳本。
  - 作者接受或否決後，用 `review.js decide --review <帳本> --candidate <候選 id> --id <決定 id> --decision accept|reject [--reason <理由>]` 記下決定。它把候選的 target 與 content 抄進新條目，候選留在原處；一個候選最多一個決定，重複決定是錯誤，不是覆寫。AI 不得代作者接受。
  - **追加規則（REQUIRED）**：帳本只追加，AI 不改寫也不刪除既有條目。`accepted` 對 AI 是唯讀：只有作者可以編輯或撤回一條已同意的 phase，AI 一律不能。AI 要新增，只能走 story-proposal 的：
    `node {story-proposal skill 根}/scripts/review.js append --review <書>/.story/reviews/<kind>/<id>.json --item <item.json> --to raw-input|candidate`
    同一個 id 已在任何清單裡，這個工具就拒絕並說明它在哪裡，檔案不變；所以「把已接受的改成否決」不是 AI 能做的動作，要作者編輯。
    作者原話用 `--to raw-input`（`RawInput` 有 `id`、`at`、`text`、`source?`）；候選用 `--to candidate`，以 `from_raw_input_ids` 指回原話、`reason` 說明為什麼提。
- [ ] 5. 驗證與編譯
  - `node {story-proposal skill 根}/scripts/review.js check --review <書>/.story/reviews/<kind>/<id>.json`
  - `node {story-long-write skill 根}/scripts/settings-compile.js check --book <書>`
  - `node .../settings-compile.js compile --book <書>`
- [ ] 6. 投影給卷綱
  - `node .../settings-compile.js project --book <書> --from <date> --to <date> --out outline/volume-XX.chronicle.json`
  - 卷綱用 `chronicle` 欄位引用這個檔。

## 不成文法的例子

概念檔（`{書}/settings/world/concept/母權社會_2029_不成文法.json`）照 `references/data/concept.schema.json`，只留中繼資料：

```json
{
  "schema_version": 1,
  "kind": "concept",
  "id": "707f398ec9d68a78",
  "topic": "母權社會",
  "name": "不成文法",
  "review_id": "review:707f398ec9d68a78"
}
```

同一份概念的 Review 帳本（`{書}/.story/reviews/concept/707f398ec9d68a78.json`）才是 phase 的家：

```json
{
  "schema_version": 1,
  "kind": "review",
  "id": "707f398ec9d68a78",
  "subject": "concept:707f398ec9d68a78",
  "raw_inputs": [{
    "id": "raw-1",
    "at": "2026-12-09T00:00:00Z",
    "text": "男性不得主持授印之儀。",
    "source": "雜項_發想.md 行 36"
  }],
  "candidates": [],
  "accepted": [{
    "id": "acc-1",
    "target": "concept:707f398ec9d68a78",
    "accepted_at": "2026-12-17T00:00:00Z",
    "content": {
      "active_from": "2029-04-17",
      "active_until": "9999",
      "effects": [{
        "effect_id": "E1",
        "text": "男性不得主持授印之儀；違者由氏族議會處以去標記。",
        "awareness": "known",
        "visibility": "secret"
      }]
    }
  }],
  "rejected": [{
    "id": "rej-1",
    "target": "concept:707f398ec9d68a78",
    "rejected_at": "2026-12-17T00:00:00Z",
    "reason": "與既有的氏族仲裁制重複",
    "content": {
      "active_from": "2029-06",
      "active_until": "9999",
      "effects": [{ "text": "改由外部氏族仲裁此爭。" }]
    }
  }]
}
```

上面那條 `rejected` 就是下次生成提案前要先讀的東西：`reason` 說明了這個點子為什麼已經被否決，`content` 留著原文。

## 反模式

- 手改 `{CLASS}.json` 或 `YEAR_MON_DATE.json`；它們是投影。
- 在概念檔再放 `accepted_items`／`current_proposal`／`rejected_items`；phase 只在 Review 帳本，`settings-compile` 會直接拒絕。
- 沒讀 `rejected` 與 `reason` 就生成提案，把作者已經否決的點子再提一遍。
- AI 直接改寫或刪除 `accepted` 裡的一條 phase，或把已接受的 phase 搬到 `rejected`；那兩種動作只有作者能做。
- 把同一個 id 追加兩次，或把它同時放進兩個清單；一份帳本只有一個落處。
- 把 rejected 的效果編進編年史。
- 用檔名或顯示名當 id；跨檔引用只用 x-tag id。
- 把 `awareness` 與 `visibility` 合成一個欄位。
- 在 `active_until` 省略時間窗；開放式一律寫 `9999`。
- 直接改書，不先走提案。
