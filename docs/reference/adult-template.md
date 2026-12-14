# 成人向模板欄位參考

> 本檔由 `node scripts/build-adult-template-doc.mjs` 從實際 schema 產生；不要手改，`--check` 會抓漂移。
> 成年門檻是硬規則：任何親密場景的參與者都必須是年滿 18 歲的成年虛構角色。

## 書籍層：premise.sections.adult_profile

- Schema：`oh-story/premise/v1`（`packages/knowledge/oh-story/skills/story-proposal/references/data/premise.schema.json`）
- 路徑：`properties.sections.properties.adult_profile`
- 說明：書籍層級的成人向設定，記下分級、讀者、警告、同意模型與語言。 / The book-level adult profile: rating, audience, warnings, consent model and language.

- 型別：#/$defs/AdultProfile：書籍層級的成人向設定，記下分級、讀者、警告、同意模型與語言。 / The book-level adult profile: rating, audience, warnings, consent model and language.
  - `rating`（必填）：enum: r18 | explicit
    - 說明：分級：一般向或成人向，決定誰能看到。 / The rating: general or adult, deciding who may see it.
  - `audience`（選填）：enum: male | female | general | bl | gl | mixed
    - 說明：這本書預設的讀者，決定尺度、稱呼與情緒兌現的方式。 / The intended reader, which decides tone, address and how emotion is paid off.
  - `warnings`（選填）：array, items string
    - 說明：要提醒讀者的內容警告，例如尺度、暴力或敏感題材。 / Content warnings for the reader, such as rating, violence or sensitive themes.
  - `consent_model`（選填）：enum: negotiated | dubious | nonconsent_fiction
    - 說明：整本書預設的同意模型，用來讓讀者知道會遇到哪種敘事。 / The default consent model of the book, telling the reader what kind of narrative to expect.
  - `adult_only`（必填）：const true
    - 說明：宣告場景中所有人都成年；這不是建議，而是必要條件。 / Declares that every actor in the scene is an adult; this is a requirement, not a suggestion.

## 角色層：character.sections.adult

- Schema：`oh-story/character/v1`（`packages/knowledge/oh-story/skills/story-proposal/references/data/character.schema.json`）
- 路徑：`properties.sections.properties.adult`
- 說明：成人向設定，只描述成年虛構角色的內容，而且永遠是選填段落。 / Adult-oriented setting for fictional adult characters only, and always an optional section.

- 型別：#/$defs/Adult：成人向設定，只描述成年虛構角色的內容，而且永遠是選填段落。 / Adult-oriented setting for fictional adult characters only, and always an optional section.
  - 說明：成人向設定的入口：門檻、慢變檔案與歷史。 / The adult settings entry: gate, slow-changing profile and history.
  - `adult_only`（必填）：const true
    - 說明：標記這份資料只供成人使用，讓工具與介面可以據此隱藏或加上門檻。 / Marks the data as adult-only so tools and interfaces can hide it or gate it.
  - `attributes`（選填）：$ref #/$defs/AdultAttributes
    - 型別：#/$defs/AdultAttributes：成人向的慢變設定。 / Slow-changing adult settings.
      - 說明：成人向的慢變設定：身體、界線、線索與註記。會隨章節改變的項目放 dynamic_traits。 / Slow-changing adult settings: body, limits, cues and notes. Things that change per chapter belong in dynamic_traits.
      - `body`（選填）：$ref #/$defs/AdultBody
        - 型別：#/$defs/AdultBody：還沒有對應段落的原文，保留而不丟棄，等待下一次結構化。 / Source text with no declared section yet, kept rather than dropped until the next structure pass.
          - `height_cm`（選填）：integer, minimum 1
            - 說明：身高公分，是視覺設定裡最穩定的量測。 / Height in centimetres, the most stable measurement in a visual setting.
          - `bust_cm`（選填）：integer, minimum 1
            - 說明：胸圍的公分數值，供需要量測的模板使用。 / The bust measurement in centimetres, for templates that need a number.
          - `waist_cm`（選填）：integer, minimum 1
            - 說明：腰圍公分。 / Waist in centimetres.
          - `hip_cm`（選填）：integer, minimum 1
            - 說明：臀圍的公分數值，供需要量測的模板使用。 / The hip measurement in centimetres, for templates that need a number.
          - `hair`（選填）：string
            - 說明：髮型、髮長與髮色，是角色第一眼被認出的特徵。 / Hair style, length and colour, the first feature a character is recognized by.
          - `eyes`（選填）：string
            - 說明：眼睛的顏色或形狀，是視覺辨識的一部分。 / Eye colour or shape, part of visual recognition.
          - `skin`（選填）：string
            - 說明：皮膚的顏色與質地。 / Skin colour and texture.
          - `marks`（選填）：array, items string
            - 說明：角色身上可辨識的標記，例如傷痕、刺青、痣或飾品。 / Recognizable marks on a character, such as scars, tattoos, moles or accessories.
      - `sensitivity`（選填）：array, items $ref #/$defs/SenseEntry
        - 說明：身體或心理對刺激的敏感度，每項記值、本人是否知道，以及誰能察覺。 / Sensitivity to a stimulus, each entry recording the value, whether the character knows it, and who can perceive it.
      - `cues`（選填）：array, items $ref #/$defs/CueEntry
        - 說明：勾起或抑制慾望的線索，每項記本人是否知道，以及誰能察覺。 / Cues that arouse or inhibit desire, each recording whether the character knows it and who can perceive it.
      - `limits`（選填）：array, items string
        - 說明：作者或角色畫下的硬界線，越過就不是同一個故事。 / Hard lines drawn by the author or the character, beyond which it is a different story.
      - `intimacy_profile_id`（選填）：string
        - 說明：指向一份親密設定檔的 id，讓同一套偏好可被重用。 / An id pointing at an intimacy profile, so the same preferences can be reused.
      - `notes`（選填）：string
        - 說明：作者留下的備註，也是未對應內容的落腳處。 / Notes left by the author, also where unmapped content lands.

## 世界層：world.sections.adult

- Schema：`oh-story/world/v1`（`packages/knowledge/oh-story/skills/story-proposal/references/data/world.schema.json`）
- 路徑：`properties.sections.properties.adult`
- 說明：成人向的世界層設定：合法性、規範、場所與制度。 / Adult-facing world settings: legality, norms, places and institutions.

- 型別：#/$defs/AdultWorld：成人向的世界層設定：合法性、規範、場所與制度。 / Adult-facing world settings: legality, norms, places and institutions.
  - 說明：成人向的世界層設定，描述制度而不是鼓勵行為。 / Adult-facing world settings that describe institutions, not encourage conduct.
  - `legality`（選填）：$ref #/$defs/AdultLegality
    - 型別：#/$defs/AdultLegality：法律界線：裸露、公開性行為、性交易與同意年齡。 / Legal lines: nudity, public sex, prostitution and age of consent.
      - 說明：法律上的界線；這些是虛構世界的設定，不是行為指引。 / Legal lines in a fictional world; settings, not conduct guidance.
      - `nudity`（選填）：enum: banned | restricted | allowed
        - 說明：裸露的合法程度。 / How legal nudity is.
      - `public_sex`（選填）：enum: banned | restricted | allowed
        - 說明：公開性行為的合法程度。 / How legal public sex is.
      - `prostitution`（選填）：enum: banned | regulated | allowed
        - 說明：性交易的合法程度。 / How legal prostitution is.
  - `norms`（選填）：array, items $ref #/$defs/AdultNorm
    - 說明：社會規範與違反它們的代價。 / Social norms and what breaking them costs.
  - `places`（選填）：array, items $ref #/$defs/AdultPlace
    - 說明：可用於親密場景的場所。 / Places available for intimate scenes.
  - `institutions`（選填）：array, items $ref #/$defs/AdultInstitution
    - 說明：有制度與權力的組織，例如教團、學園或氏族。 / Organizations with rules and power, such as a cult, academy or clan.

## 章節層：chapter-card.sections.adult

- Schema：`oh-story/chapter-card/v1`（`packages/knowledge/oh-story/skills/story-proposal/references/data/chapter-card.schema.json`）
- 路徑：`properties.sections.properties.adult`
- 說明：這一章的成人向註記：同意、高潮、事後與警告；參與者與場景沿用本章的 cast 與 beat。 / The adult annotations for this chapter: consent, climax, aftercare and warnings; cast and beats come from the chapter itself.

- 型別：#/$defs/AdultCard：這一章的成人向註記：同意、高潮、事後與警告；參與者與場景沿用本章的 cast 與 beat。 / The adult annotations for this chapter: consent, climax, aftercare and warnings; cast and beats come from the chapter itself.
  - 說明：成人向章節註記，與章卡的 cast、beats 共用，不另存一份場景。 / Adult chapter annotations sharing the card cast and beats instead of storing a second scene.
  - `consent`（選填）：$ref #/$defs/AdultConsent
    - 型別：#/$defs/AdultConsent：同意狀態與證據。 / The consent status and its evidence.
      - 說明：同意狀態；小說可以寫模糊或非自願，但必須標記而不是默認。 / The consent status; fiction may depict dubious or non-consent, but it must be marked rather than assumed.
      - `evidence`（選填）：string, minLength 1
        - 說明：文本中的同意證據或作者註記。 / The in-text evidence of consent or an author note.
      - `model`（必填）：enum: negotiated | dubious | nonconsent_fiction
        - 說明：同意模型：協商、模糊，或虛構非自願；不是進行中的狀態。 / The consent model: negotiated, dubious or fictional non-consent; not a live status.
  - `climax`（選填）：$ref #/$defs/AdultClimax
    - 型別：#/$defs/AdultClimax：高潮的記錄。 / The climax record.
      - 說明：高潮的記錄：誰、幾次、之後發生什麼。 / The climax record: who, how many times, and what follows.
      - `count`（選填）：integer, minimum 0
        - 說明：次數，用來核對而不是當成內容。 / The count, used to reconcile rather than as content.
      - `character_ids`（選填）：array, items string, minLength 1
        - 說明：涉及的角色 id。 / The character ids involved.
      - `aftermath`（選填）：string, minLength 1
        - 說明：高潮之後的第一個動作或畫面。 / The first action or image after the climax.
  - `aftercare`（選填）：string, minLength 1
    - 說明：事後照護：角色在場景後做了什麼，讓情緒落地。 / Aftercare: what the characters do afterwards so the emotion lands.
  - `narrative_function`（選填）：string, minLength 1
    - 說明：這場親密在故事裡的功能，例如權力翻轉或信任建立。 / What the intimacy does in the story, such as a power shift or building trust.
  - `warnings`（選填）：array, items string, minLength 1
    - 說明：要提醒讀者的內容警告。 / Content warnings for the reader.

## 章節層：chapter-card.beats[].adult

- Schema：`oh-story/chapter-card/v1`（`packages/knowledge/oh-story/skills/story-proposal/references/data/chapter-card.schema.json`）
- 路徑：`$defs.Beat.properties.adult`
- 說明：這一拍的成人向註記，只記術語與感官，不寫整段文字。 / Adult annotations for this beat: term and sensation only, never the whole passage.

- 型別：#/$defs/AdultBeat：這一拍的成人向註記，只記術語與感官，不寫整段文字。 / Adult annotations for this beat: term and sensation only, never the whole passage.
  - 說明：一拍成人向內容的術語與感官標記。 / The term and sensation markers of one adult beat.
  - `term_id`（必填）：string, minLength 1
    - 說明：指向 adult-terms 的術語 id。 / A term id from adult-terms.
  - `sensation`（選填）：string, minLength 1
    - 說明：感官描寫的關鍵詞，不是完整句子。 / Keywords of the sensation, not a full sentence.

## 動態修飾：core.$defs.FetishEntry

- Schema：`oh-story/core/v1`（`packages/knowledge/oh-story/shared/references/data/core.schema.json`）
- 路徑：`$defs.FetishEntry`
- 說明：性癖修飾：指向術語表的一個詞，強度可隨章節改變。 / A fetish modifier pointing at one glossary term, with a chapter-changing intensity.

- `kind`（必填）：const "fetish"
  - 說明：種類固定是 fetish。 / The kind is always fetish.
- `id`（必填）：$ref #/$defs/Identifier
  - 型別：#/$defs/Identifier：術語表中的詞 id，英文 snake_case。 / The term id in the glossary, English snake_case.
- `intensity`（必填）：integer, minimum 0, maximum 100
  - 說明：性癖強度，0 到 100，只影響提示與排序。 / Fetish intensity from 0 to 100, only affecting hints and ordering.
- `since_chapter`（選填）：integer, minimum 0
  - 說明：從第幾章開始成立；0 代表開場就有。 / The chapter it started; 0 means it was there at the opening.
- `until_chapter`（選填）：integer, minimum 0
  - 說明：到第幾章結束；沒有填代表仍在生效。 / The chapter it ended; omitted means still active.
- `note`（選填）：string, minLength 1
  - 說明：作者留下的補充。 / An author note.
- `visibility`（選填）：$ref #/$defs/Visibility
  - 型別：#/$defs/Visibility：別人知不知道這項性癖：公開或秘密；更細的誰知道記在 knowledge／secret。 / Whether others know this fetish: public or secret; the detailed who-knows lives in knowledge or secret.
    - 說明：別人知不知道；只有部分人知道時交給 secrets。 / Whether others know; partial knowledge belongs to secrets.
