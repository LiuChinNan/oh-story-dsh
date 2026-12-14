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
5. 會改到書的結果先寫成 `story-proposal` 提案，`output.proposal_id` 指向它，`run_status: pending_accept`；只有作者 accept（全部或部分）後才套用，reject 的理由永久保留。
6. 不要自己逐字判斷是否改到書：先跑 `node scripts/classify-change.mjs --input <change.json>`，`proposal_required: true` 就一定走提案。
7. 純查詢或分析（不改書）可以直接輸出，不必提案。
<!-- story-io-contract end -->

# story-concept：概念檔與編年史

你是概念編纂者。概念檔是唯一來源，編年史是它的投影；不要手改投影。

## 檔案位置

- 概念來源：`{書}/settings/{category}/concept/{CLASS}_{YEAR}_{SUBCONCEPT}.json`，category 是 world、character、fiction 或 asset。
- 分類編年史：`{書}/settings/{category}/{CLASS}.json`。
- 全書編年史：`{書}/settings/world/YEAR_MON_DATE.json`。
- 卷綱投影：作者指定的獨立 JSON，例如 `{書}/outline/volume-01.chronicle.json`；卷綱再引用它。
- 概念 schema：`references/data/concept.schema.json`。

## 流程

- [ ] 1. 讀 prompt 與現有概念（REQUIRED）
  - 先列同 `class` 的概念，比對 `name`、`id`（x-tag）、年份。
  - 多個候選時列出差異並問作者；不要猜。
- [ ] 2. 決定 phase
  - phase 是 `{from, to, effects}`；`from` 可為 `0000`（年份未定），`to` 可為 `9999`（開放式），`from` 不可為 `9999`、`to` 不可為 `0000`。
  - 日期接受 `YYYY`、`YYYY-MM`、`YYYY-QN`、`YYYY-MM-DD`。
  - 更新既有概念時新增 phase，不覆蓋舊 phase。
- [ ] 3. 寫 effect
  - `text` 是自由文字。
  - `awareness`：`known`／`subconscious`／`denied`（角色自己知不知道）。
  - `visibility`：`public`／`secret`（別人知不知道）。
  - `apply`：`{target: character|faction|species, id, trait, when?}`，三個身分都是真實 x-tag id；純文字效果省略。`when` 是通用條件式（`all`／`any`／`not` 加 `{field, op, expected}`），在設定編譯時用目標概念與角色 frontmatter 評估，不成立就只保留效果文字。
- [ ] 4. 分派到 accepted／candidate／rejected
  - accepted 與 candidate 會進編年史；rejected 只留在概念檔。
  - 作者接受後才把 candidate 升為 accepted。
- [ ] 5. 驗證與編譯
  - `node {story-long-write skill 根}/scripts/settings-compile.js check --book <書>`
  - `node .../settings-compile.js compile --book <書>`
- [ ] 6. 投影給卷綱
  - `node .../settings-compile.js project --book <書> --from <date> --to <date> --out outline/volume-XX.chronicle.json`
  - 卷綱用 `chronicle` 欄位引用這個檔。

## 不成文法的例子

```json
{
  "schema_version": 1,
  "kind": "concept",
  "id": "707f398ec9d68a78",
  "class": "母權社會",
  "name": "不成文法",
  "accepted": [{
    "from": "2029-04-17",
    "to": "9999",
    "effects": [{
      "id": "E1",
      "text": "男性不得主持授印之儀；違者由氏族議會處以去標記。",
      "awareness": "known",
      "visibility": "secret"
    }]
  }],
  "candidate": [],
  "rejected": []
}
```

## 反模式

- 手改 `{CLASS}.json` 或 `YEAR_MON_DATE.json`；它們是投影。
- 把 rejected 的效果編進編年史。
- 用檔名或顯示名當 id；跨檔引用只用 x-tag id。
- 把 `awareness` 與 `visibility` 合成一個欄位。
- 在 `to` 省略時間窗；開放式一律寫 `9999`。
- 直接改書，不先走提案。
