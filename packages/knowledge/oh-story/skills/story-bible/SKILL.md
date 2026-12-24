---
name: story-bible
version: 1.0.0
description: "設定集索引與一致性檢查。掃描角色、勢力、世界觀設定檔，產生 settings/_index.json，並找出檔名與 frontmatter 名稱不一致、嚴格或近似重複的名稱、缺少或過時的索引。只讀不改設定檔，不合併條目。觸發方式：/story-bible、設定集索引、重建設定索引、檢查設定重複、角色世界觀清單。"
metadata: {"openclaw":{"source":"https://github.com/zenstory-ai/oh-story-claudecode"}}
---

<!-- story-io-contract begin -->
## JSON 輸入與輸出契約

1. 先把作者的需求整理成 `story-bible-input` JSON（schema 在 `references/data/story-bible-input.schema.json`）。
2. 缺欄位、型別不對，或值不在 enum 裡時，逐項問作者；不要猜，也不要先做再補。
3. 用 `json-schema.js` 驗證輸入；不通過就停，回報缺什麼。
4. 完成後只輸出 `story-bible-output` JSON（schema 在 `references/data/story-bible-output.schema.json`）；需要更多資訊時用 `run_status: needs_input` 並列 `questions`。
5. 會改到書的結果（正文或任何 schema state）先寫成 `story-proposal` 提案，`output.proposal_id` 指向它，`run_status: pending_accept`；只有作者 accept（全部或部分）後才套用，reject 的理由永久保留。state 變更至少包含：角色成長、死亡、轉學或遠行；派閥被消滅或合併；場景或道具被永久破壞或換持有者；秘密被公開或新增知情者。
6. 不要自己逐字判斷是否改到書：先跑 `node scripts/classify-change.mjs --input <change.json>`，`proposal_required: true` 就一定走提案。
7. 純查詢或分析（不改書）可以直接輸出，不必提案。
<!-- story-io-contract end -->
# story-bible：設定集索引與一致性檢查

設定集是書的 bible：`settings/characters/`、`settings/factions/`、`settings/world/`，一個條目一個檔。這個 skill 只讀、建索引、報衝突；不改設定內容，也不合併條目。

沒有專屬 UI。索引是檔案，任何能讀 Markdown 的介面都可以顯示。

## 硬規則

- 設定檔是作者的內容。本 skill 不編輯、不刪除、不自動合併；合併是作者的決定，要走 `/story-proposal`。
- `settings/_index.json` 是產生物，重建會整個覆蓋，不存手工內容。
- 索引輸出必須是確定的：同一批檔案重跑，內容逐字相同，不含日期。
- 草稿不算正式設定。目前草稿來源是 `.story/candidates/`。
- 追蹤主帳 `tracking/_tracking-state.json` 不歸這裡管。

## 工作流程

1. `list`：列出正式條目與草稿數。
2. `check`：報 `name-mismatch`（frontmatter 名稱與檔名不一致，error）、`duplicate-name`（嚴格或近似重複，warning）、`index-missing`、`index-stale`。
3. `index --apply`：重建 `settings/_index.json`。預設乾跑。
4. `migrate --apply`：把 `settings/{characters,factions,world}/*.md` 包成對應 kind 的 JSON 文件，內文原樣放 `body`；`.md` 不改不刪。既有 JSON 不同時報 `conflict`，要 `--force` 才覆蓋。
5. `structure --target <kind>:<id> --apply`（`character`／`faction`／`world`，以及 `premise`／`synopsis`／`prose-style`／`relationship-map`／`visual-setting`／`image-prompt-set`）：把 `body` 依標題拆進宣告的 sections；未對應的文字留在 `notes.text`，不丟棄。預設乾跑；`--apply` 要改寫設定文件的位元組時，需要一份已接受的提案覆蓋那個 target（走 `/story-proposal`，規則見 `references/settings-groups.md`）。缺少提案時整個指令在任何寫入前被拒絕，並印出下一步（`proposal.js create` → `accept` → 重跑）。
4. 要改設定時，建立 `/story-proposal` 提案，不要直接改檔。
5. 要從正文反推設定時，走 `story-long-write` 的 `reverse-settings.js`。

## CLI

```text
node bible.js list  --book <dir> [--json]
node bible.js check --book <dir> [--json]
node bible.js index --book <dir> [--apply] [--json]
node bible.js migrate --book <dir> [--group characters|factions|world] [--apply] [--force] [--json]
node bible.js structure --book <dir> --target <kind:id> [--apply] [--json]
```

退出碼：0 成功；`check` 有 error 時 1；`structure --apply` 缺少已接受的提案時也是 1（拒絕時不寫任何檔，含 Review 帳本）；2 用法錯誤。

`--json` 輸出 `{ "schema": "story-bible/v1", ... }`，並經 `scripts/json-schema.js` 對 `references/data/bible-output.schema.json` 驗證；驗證失敗即非零退出，不印出不合格的 JSON。

## 檔案

- `settings/_index.json`：索引，含設定檔清單與疑似重複。
- `references/settings-groups.md`：分組、名稱正規化與索引格式。
