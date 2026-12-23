# 成人向模板欄位參考

> 本檔由 `node scripts/build-adult-template-doc.mjs` 從實際 schema 產生；不要手改，`--check` 會抓漂移。
> 成年門檻是硬規則：任何親密場景的參與者都必須是年滿 18 歲的成年虛構角色。

## 書籍層：premise.sections.adult_profile

- Schema：`oh-story/premise/v1`（`packages/knowledge/oh-story/skills/story-proposal/references/data/premise.schema.json`）
- 路徑：`properties.sections.properties.adult_profile`
- 說明：書籍層級的成人向設定，記下分級、讀者、警告、同意模型與語言。

- 型別：#/$defs/Premise.AdultProfile：書籍層級的成人向設定，記下分級、讀者、警告、同意模型與語言。
  - `content_rating`（必填）：$ref #/$defs/Premise.ContentRating
    - 型別：#/$defs/Premise.ContentRating：分級：這本書的成人尺度；與 direction 共用同一個值集，不再各留一份。
      - 說明：內容分級，決定工具是否顯示、是否要求年齡確認。值是有序的：general < r18 < explicit；explicit 隱含 18 禁。
  - `audience`（選填）：$ref #/$defs/Premise.Audience
    - 型別：#/$defs/Premise.Audience：這本書預設的讀者；與 direction 共用同一份值集，不再各留一份。
      - 說明：這本書預設的讀者，決定尺度、稱呼與情緒兌現的方式。
  - `warnings`（選填）：array, items string
    - 說明：要提醒讀者的內容警告，例如尺度、暴力或敏感題材。
  - `limits`（選填）：array, items string
    - 說明：全書共用的硬界線，越過就不是同一個故事；不再每個角色各存一份。
  - `consent_model`（選填）：string, minLength 1
    - 說明：整本書預設的同意模型，用來讓讀者知道會遇到哪種敘事；例如 negotiated、dubious、nonconsent_fiction，值是例子，不是封閉清單。
  - `adult_only`（必填）：const true
    - 說明：宣告場景中所有人都成年；這不是建議，而是必要條件。

## 角色層：character.sections.sexual

- Schema：`oh-story/character/v1`（`packages/knowledge/oh-story/skills/story-proposal/references/data/character.schema.json`）
- 路徑：`properties.sections.properties.sexual`


## 世界層：world.sections.norms

- Schema：`oh-story/world/v1`（`packages/knowledge/oh-story/skills/story-proposal/references/data/world.schema.json`）
- 路徑：`properties.sections.properties.norms`
- 說明：社會規範，派閥與世界共用同一個型別。


## 章節層：Intimacy.Record

- Schema：`oh-story/module/intimacy/v1`（`packages/knowledge/oh-story/shared/references/data/intimacy.module.schema.json`）
- 路徑：`$defs.Intimacy.Record`
- 說明：成人向的記錄層：這一章實際寫到的內容，同意、警告、高潮、事後照護、敘事功能與給寫手的回看提示。計畫用的相位、標籤與呈現方式不在這裡，那些是 Intimacy.Plan。

- `consent`（選填）：$ref #/$defs/Intimacy.Consent
  - 型別：#/$defs/Intimacy.Consent：同意狀態與證據。
    - 說明：同意狀態；小說可以寫模糊或非自願，但必須標記而不是默認。
    - `evidence`（選填）：string, minLength 1
      - 說明：文本中的同意證據或作者註記。
    - `model`（必填）：string, minLength 1
      - 說明：同意模型，例如 negotiated、dubious、nonconsent_fiction；值是例子，不是封閉清單。
- `warnings`（選填）：array, items string, minLength 1
  - 說明：要提醒讀者的內容警告。
- `orgasm`（選填）：object
  - 說明：性高潮的記錄：誰、幾次、之後發生什麼。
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
- `direction`（選填）：string, minLength 1
  - 說明：給寫手的提示：要強調什麼、避免什麼；不驗證。

## 章節層：narrative Beat

- Schema：`oh-story/module/narrative/v1`（`packages/knowledge/oh-story/shared/references/data/narrative.module.schema.json`）
- 路徑：`$defs.Beat`

- `beat`（必填）：string, minLength 1
  - 說明：故事的最小轉變單位：一個動作、一個發現或一個決定改變了局面。
- `serial_id`（選填）：string
  - 說明：節拍的序列 id；在同一細綱內唯一且穩定，引用端以 serial_id 指名。
- `perspective`（選填）：$ref #/$defs/Beat.Perspective
  - 型別：#/$defs/Beat.Perspective：這一拍的敘述視角與揭示安排。
    - 說明：這一拍的敘述視角與揭示安排：從誰的眼睛說，以及哪個事實如何被知道。
    - `viewpoint_id`（選填）：$ref oh-story/core/v1#/$defs/CharacterRef
      - 說明：這一拍從誰的眼睛說，決定讀者跟著誰知道。它指向角色，與場景的 viewpoint_id 是同一個概念。
    - `reveal`（選填）：$ref #/$defs/Beat.RevealMove
      - 型別：#/$defs/Beat.RevealMove：揭示：哪個事實、給哪個受眾、在什麼時候、用什麼方式知道。
        - 說明：一次揭示的計畫：指向真相層的事實，分開記受眾與章號；它是計畫，不是事實本身。
        - `fact_id`（必填）：$ref oh-story/core/v1#/$defs/Ref
          - 說明：被揭示的事實，例如 fact:F001。
        - `audience`（必填）：enum: reader | characters | public
          - 說明：這次揭示給誰；與 Knowledge.RevealAudience 同一組值。
        - `holder_id`（選填）：$ref oh-story/core/v1#/$defs/Ref
          - 說明：這次揭示改變哪個持有者的 belief，例如 character:<id> 或 faction:<id>；audience 是 reader／public 時省略。它與 fact_id 合起來就是 belief 的主鍵。
        - `at_chapter`（必填）：$ref oh-story/core/v1#/$defs/ChapterNumber
          - 說明：計畫在哪一章揭示。
        - `method`（選填）：string, minLength 1
          - 說明：揭示方式，例如目睹、轉述、文件或推理。
- `intimacy`（選填）：$ref #/$defs/Beat.Intimacy
  - 型別：#/$defs/Beat.Intimacy：這一拍的親密 profile：尺度、同意與動作的安排。
    - `term_id`（選填）：string, minLength 1
      - 說明：指向 adult-terms 的術語 id。
- `politics`（選填）：$ref oh-story/module/social/v1#/$defs/Relation.Politics
  - 說明：這一拍的權力 profile：誰在爭什麼、立場是什麼。
- `dramaturgy`（選填）：$ref #/$defs/Beat.Dramaturgy
  - 型別：#/$defs/Beat.Dramaturgy：這一拍的戲劇結構：想要什麼、被什麼擋住、是否是反轉點。
    - `is_turn`（選填）：boolean
      - 說明：局面反轉的那一刻：預期被推翻，或權力換手。
    - `move`（選填）：enum: setup | pressure | turn | reveal | climax | aftermath
      - 說明：這一拍的戲劇動作：鋪陳、加壓、反轉、揭露、高潮或餘波。
- `triggers_after`（選填）：array, items $ref oh-story/module/narrative/v1#/$defs/Trigger
  - 說明：這個 beat 之後、下一個 beat 之前要觸發的事件；預設空，缺席等同空清單。
- `parent_id`（選填）：string, minLength 1
  - 說明：母 beat 的 id；子 beat 用它表達兩層結構，母 beat 不因抽換子 beat 而改變。
- `declared`（選填）：array, items $ref #/$defs/Beat.Intent
  - 說明：這一拍打算造成的狀態變化；接受前與本章事務的狀態路徑對照，不符要附偏離理由。
- `forbidden`（選填）：array, items string, minLength 1
  - 說明：這一拍不許觸碰的事實或話題，逐條非空文字；省略即無禁區。

## 動態修飾：core.$defs.FetishEntry

- Schema：`oh-story/core/v1`（`packages/knowledge/oh-story/shared/references/data/core.schema.json`）
- 路徑：`$defs.FetishEntry`
