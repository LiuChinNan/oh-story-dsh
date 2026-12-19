# Agent Note: apply 條件只讀角色 JSON 契約

Status: Implemented

## Problem

`settings-compile` 評估 `apply.when` 時，角色事實是從 `settings/characters/*.md` 的 frontmatter 讀的。但書內產物除了章節正文一律是 JSON，角色文件的正本是 `settings/characters/<id>.json`（`Character.Profile`）。只有 JSON 的書因此讀不到任何角色事實，條件默默不成立。另一方面，`gender`、`role` 被列為可用 fact，角色契約卻沒有這兩個欄位；而 bible 遷移時把 frontmatter 整段丟進 `sections.notes`，身分並沒有進 `identity`。

## Decision

- `Character.Identity` 新增 `gender`，enum 沿用既有 frontmatter 契約的 `female`／`male`／`nonbinary`／`unknown`；不知道就寫 `unknown`，不猜。
- `structureCharacter` 先把 frontmatter 從正文取出，映射契約有的身分欄位（`name`、`age`、`gender`、`species`、`origin`、`slug`）進 `sections.identity`，再把剩下的 body 拆段落。frontmatter 不再落進 `notes`。
- `characterFacts` 讀 `settings/characters/*.json` 的 `sections.identity`，以 `identity.name` 當索引；沒有 identity 的文件略過。
- `APPLY_FACT_NAMES` 移除 `role`（角色契約沒有這個欄位），`gender` 保留，並加入 `species`、`origin`、`slug`。
- 不再讀 Markdown frontmatter 當事實來源，也不保留別名索引；身分只有一份。

## Alternatives considered

- 繼續讀 `.md`：拒絕。那不是資料契約，JSON-only 的書會靜默失去事實。
- 兩種都讀：拒絕。兩個真相，而且同名時誰贏說不清。
- 把 `gender` 留在 notes 或當 dynamic trait：拒絕。它是穩定的身分事實，條件要能直接讀；放在 notes 等於沒有欄位。

## Consequences

- 既有條件若寫 `role`，`check` 現在會回報未知 fact，必須改寫成契約有的欄位。
- 沒有 `sections.identity` 的角色文件被略過，不猜名字。
- `settings-compile` 不再依賴 `book_lint.js` 的 `parseFrontmatter`。
- frontmatter 的其他鍵（例如 `status`、`aliases`）不再自動變 fact；要用的話得先進契約。

## Verification

`node --test scripts/tests/settings-compile.test.mjs scripts/tests/bible.test.mjs`：全過。
