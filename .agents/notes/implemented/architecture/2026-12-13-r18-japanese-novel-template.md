# Agent Note: R-18 日式小說的設定模板

Status: Implemented

## Problem

`adult` 目前只是 character 的一個空殼段落：`adult_only`、`actor_age`、幾個線索陣列。它不像日式 R-18 小說的設定，也不足以讓 AI 寫得一致。日式 R-18 作品的設定有自己的固定層次：人物檔案、身體與經驗、性癖與感度、場所與制度、用語、以及每一場戲的組裝。需要先有一個貼合的模板，再談要進哪些 kind。

## Proposal

先定五層模板。所有涉及親密的角色一律成年：`adult.gate.adult_only` 是硬布林，年齡取個人狀態的 `age`，其次是 `identity.age`，必須 `>= 18`；時間跳躍允許 state 大於 identity 的起點。這是硬門檻，不是提示。

### 1. 書籍層（`adult_profile`）

- `rating`：`r18` 或 `explicit`。
- `audience`：`male`、`female`、`general`、`bl`、`gl`、`mixed`。
- `warnings[]`：例如 `explicit_sexual_content`、`nonconsent_fiction`、`violence`。
- `consent_model`：`negotiated`、`dubious`、`nonconsent_fiction`（後兩者只在小說脈絡，且要有作者註記）。
- `language`：`{ metadata: "ja", ids: "en" }`。顯示文字可用日文，id 一律英文 snake_case。
- `age_gate`：`all_actors_adult: true`。

### 2. 人物層（`character.adult`）

- `gate`：`{ adult_only: true }`。年齡不另存：取 `PersonState.age`，其次 `identity.age`，需 `>= 18`。
- `profile`：`{ rating, body, sensitivity, cues: { excitation, inhibition }, limits, intimacy_profile_id, notes }`。
- `history`：`{ partners, first_time, history[] }`，是有序紀錄，不是特質集合。
- 性癖：走 `dynamic_traits` 的 `fetish` kind：`{ kind: "fetish", id, intensity: 0..100, since_chapter? }`。

### 3. 世界層（`world.adult`）

- `legality`：`{ nudity, public_sex, prostitution, age_of_consent }`。
- `norms[]`：社會規範與它們的代價。
- `places[]`：`{ id, name, privacy, capacity, features[] }`。
- `institutions[]`：例如教團、學園、氏族。

### 4. 用語層（`adult_terms`）

- 每筆：`{ id, ja, en, category, aliases[] }`。
- `category`：`body`、`act`、`position`、`prop`、`place`、`practice`。
- 日文是顯示名，英文 id 是穩定鍵。例：`{ "id": "fellatio", "ja": "フェラチオ", "en": "fellatio", "category": "act" }`。

### 5. 場景層（`adult_scene`）

一場戲是被組裝的，不是一段散文：

```json
{
  "schema_version": 1,
  "kind": "adult-scene",
  "id": "vol02.ch03.s02",
  "sections": {
    "where": { "world_id": "old_theatre", "place_id": "dressing_room", "privacy": "semi_private" },
    "when": { "chapter": 23, "story_time": "秋祭第二夜", "duration": "short" },
    "who": [
      { "character_id": "lin_wan", "undress": "partial", "state": "flustered" },
      { "character_id": "jiang_chen", "undress": "none" }
    ],
    "consent": { "status": "negotiated", "evidence": "口頭答應，但可隨時停" },
    "acts": [
      { "term_id": "kiss", "beat": "試探", "sensation": "唇、齒、呼吸", "dialogue": "……" }
    ],
    "climax": { "who": ["lin_wan"], "count": 1, "after": "手指停在髮間" },
    "aftercare": "她把外套披回去，沒有立刻離開。",
    "narrative_function": "她第一次讓別人決定節奏。",
    "warnings": ["explicit_sexual_content"]
  }
}
```

`acts[]` 只記拍點與功能，不記整段文字；散文仍寫在正文。

## Naming

- `kind`：kebab-case（`adult-scene`、`adult-terms`、`adult-profile`）。
- 欄位：snake_case。
- `$defs`：PascalCase（`ActBeat`、`Partner`, `BodyProfile`）。
- 日文只出現在 `ja` 或顯示欄位。

## Adversarial review

- 不做成性行為檢查表。模板的目的是穩定設定與稱呼，不是把散文拆成步驟。
- 不把成人內容放進通用 kind 的必填欄位；`adult` 一律 optional，且以 `actor_age` 門檻擋住未成年人。
- 不複製任何既有作品的內容；只用結構。
- `nonconsent_fiction` 是敘事標記，不是行為指引；作者要在 `consent.evidence` 說明小說脈絡。
- 不讓 `ja` 欄位變成第二個身分鍵；id 仍是英文。

## Landing

1. 先把 `adult_profile` 併進 `premise.direction` 或獨立的 `adult-profile` kind。
2. 補 `character.adult` 的 `gate`／`profile`／`history` 與 `fetish` dynamic kind。
3. 建 `adult-terms` 與 `adult-scene` schema。
4. 用一本暫存書做 round-trip，最後才碰真實書稿。

## Risks

- 欄位一旦太多，作者會跳過；先只做 `adult_profile`、`character.adult` 與 `adult_scene` 三種。
- 日文詞與英文 id 會漂移；以 `adult_terms` 為唯一詞彙表。
- 成人內容的審查邊界由作者決定；schema 只保證成年門檻與結構。

來源：`github.work.wenyi/state` 的 `analysis.json`（`content_rating`、`pragmatics`、性刺激／抑制線索）；`github.work.novel.antqueen_2029` 的角色卡（身體檔案、淫語等級、隱藏幻想、私密禁忌與破裂條件、四態反應庫）；本 repo 的 `character.schema.json` 與 `AGENTS.md` 的成年門檻。
