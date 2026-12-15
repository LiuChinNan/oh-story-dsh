# 成人向模板欄位參考

> 本檔由 `node scripts/build-adult-template-doc.mjs` 從實際 schema 產生；不要手改，`--check` 會抓漂移。
> 成年門檻是硬規則：任何親密場景的參與者都必須是年滿 18 歲的成年虛構角色。

## 書籍層：premise.sections.adult_profile

- Schema：`oh-story/premise/v1`（`packages/knowledge/oh-story/skills/story-proposal/references/data/premise.schema.json`）
- 路徑：`properties.sections.properties.adult_profile`
- 說明：書籍層級的成人向設定，記下分級、讀者、警告、同意模型與語言。

- 型別：#/$defs/AdultProfile：書籍層級的成人向設定，記下分級、讀者、警告、同意模型與語言。
  - `content_rating`（必填）：$ref #/$defs/ContentRating
    - 型別：#/$defs/ContentRating：分級：這本書的成人尺度；與 direction 共用同一個值集，不再各留一份。
      - 說明：內容分級，決定工具是否顯示、是否要求年齡確認。值是有序的：general < r18 < explicit；explicit 隱含 18 禁。
  - `audience`（選填）：$ref #/$defs/Audience
    - 型別：#/$defs/Audience：這本書預設的讀者；與 direction 共用同一份值集，不再各留一份。
      - 說明：這本書預設的讀者，決定尺度、稱呼與情緒兌現的方式。
  - `warnings`（選填）：array, items string
    - 說明：要提醒讀者的內容警告，例如尺度、暴力或敏感題材。
  - `limits`（選填）：array, items string
    - 說明：全書共用的硬界線，越過就不是同一個故事；不再每個角色各存一份。
  - `consent_model`（選填）：enum: negotiated | dubious | nonconsent_fiction
    - 說明：整本書預設的同意模型，用來讓讀者知道會遇到哪種敘事。
  - `adult_only`（必填）：const true
    - 說明：宣告場景中所有人都成年；這不是建議，而是必要條件。

## 角色層：character.sections.adult

- Schema：`oh-story/character/v1`（`packages/knowledge/oh-story/skills/story-proposal/references/data/character.schema.json`）
- 路徑：`properties.sections.properties.adult`


## 世界層：world.sections.norms

- Schema：`oh-story/world/v1`（`packages/knowledge/oh-story/skills/story-proposal/references/data/world.schema.json`）
- 路徑：`properties.sections.properties.norms`
- 說明：社會規範，派閥與世界共用同一個型別。


## 章節層：chapter-card.sections.scene

- Schema：`oh-story/chapter-card/v1`（`packages/knowledge/oh-story/skills/story-proposal/references/data/chapter-card.schema.json`）
- 路徑：`properties.sections.properties.scene`
- 說明：這一章的親密場景：同意、高潮、事後照護與警告。

- 型別：#/$defs/IntimateScene：這一章的親密場景：同意、高潮、事後照護與警告。
  - 說明：成人向章節註記，與章卡的 cast、beats 共用，不另存一份場景。
  - `consent`（選填）：$ref #/$defs/AdultConsent
    - 型別：#/$defs/AdultConsent：同意狀態與證據。
      - 說明：同意狀態；小說可以寫模糊或非自願，但必須標記而不是默認。
      - `evidence`（選填）：string, minLength 1
        - 說明：文本中的同意證據或作者註記。
      - `model`（必填）：enum: negotiated | dubious | nonconsent_fiction
        - 說明：同意模型：協商、模糊，或虛構非自願；不是進行中的狀態。
  - `climax`（選填）：$ref #/$defs/AdultClimax
    - 型別：#/$defs/AdultClimax：高潮的記錄。
      - 說明：高潮的記錄：誰、幾次、之後發生什麼。
      - `count`（選填）：integer, minimum 0
        - 說明：次數，用來核對而不是當成內容。
      - `character_ids`（選填）：array, items string, minLength 1
        - 說明：涉及的角色 id。
      - `aftermath`（選填）：string, minLength 1
        - 說明：高潮之後的第一個動作或畫面。
  - `aftercare`（選填）：string, minLength 1
    - 說明：事後照護：角色在場景後做了什麼，讓情緒落地。
  - `narrative_function`（選填）：string, minLength 1
    - 說明：這場親密在故事裡的功能，例如權力翻轉或信任建立。
  - `warnings`（選填）：array, items string, minLength 1
    - 說明：要提醒讀者的內容警告。

## 章節層：chapter-card.beats[]

- Schema：`oh-story/chapter-card/v1`（`packages/knowledge/oh-story/skills/story-proposal/references/data/chapter-card.schema.json`）
- 路徑：`$defs.Beat`

- `id`（選填）：string
  - 說明：識別碼，在同一類物件中唯一且穩定。
- `beat`（必填）：string, minLength 1
  - 說明：故事的最小轉變單位：一個動作、一個發現或一個決定改變了局面。
- `turn`（選填）：boolean
  - 說明：局面反轉的那一刻：預期被推翻，或權力換手。
- `reveal`（選填）：string
  - 說明：揭示：誰在什麼時候知道，以及用什麼方式知道。
- `term_id`（選填）：string, minLength 1
  - 說明：指向 adult-terms 的術語 id。
- `sensation`（選填）：string, minLength 1
  - 說明：感官描寫的關鍵詞，不是完整句子。

## 動態修飾：core.$defs.FetishEntry

- Schema：`oh-story/core/v1`（`packages/knowledge/oh-story/shared/references/data/core.schema.json`）
- 路徑：`$defs.FetishEntry`
- 說明：性癖修飾：指向術語表的一個詞，強度可隨章節改變。

- `kind`（必填）：const "fetish"
  - 說明：種類固定是 fetish。
- `intensity`（必填）：$ref #/$defs/Percent
  - 型別：#/$defs/Percent：性癖強度，0 到 100，只影響提示與排序。
    - 說明：0 到 100 的整數，只影響提示與排序。
- `target_slug`（必填）：$ref #/$defs/Slug
  - 型別：#/$defs/Slug：術語表中的詞 id，英文 snake_case。
    - 說明：小寫英文、數字與連字號組成的穩定 id；角色或檔名的 slug，個人狀態檔的檔名必須與 character 一致，顯示名另外放在 name。
